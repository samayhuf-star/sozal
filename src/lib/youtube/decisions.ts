import "server-only";

import type { Prisma } from "@prisma/client";

import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { cancelPublish } from "@/lib/jobs/queue";
import { schedulePostJob } from "@/lib/publishing";
import { feedSlotKey, isAgenticAiTitle, joinCaption, nextDecision, parseBdtLocal, parseKey, rescheduleDelta, splitCaption, type Decision, type DecisionAction } from "@/lib/youtube/approval";
import { getYoutubeEpisodes, type EpisodeSlot } from "@/lib/youtube/episode-feed";
import { appUrl } from "@/lib/env";
import { optimizeVideo, type OptimizeResult } from "@/lib/youtube/optimizer";
import { parseHashtagInput } from "@/lib/youtube/post-score";
import { analyseThumbnail } from "@/lib/youtube/thumbnail-fetch";
import { feedItem, toDecisionView } from "@/lib/youtube/video-items";

const MIN_LEAD_MS = 60_000;

export type DecisionRow = Awaited<ReturnType<typeof prisma.youTubeScheduleDecision.findMany>>[number];

export async function loadDecisions(keys?: string[]): Promise<Map<string, DecisionRow>> {
  const rows = keys ? await prisma.youTubeScheduleDecision.findMany({ where: { slotKey: { in: keys } } }) : await prisma.youTubeScheduleDecision.findMany();
  return new Map(rows.map((row) => [row.slotKey, row]));
}

export type ActionInput =
  | { action: DecisionAction; keys: string[]; note?: string }
  | { action: "optimize"; keys: string[] }
  | { action: "reschedule"; keys: string[]; request: { mode: "shift"; days: number } | { mode: "set"; at: string } }
  | { action: "edit"; key: string; title?: string; description?: string; hashtags?: string[]; thumbnailUrl?: string | null; publishAt?: string | null };

export interface ActionResult {
  key: string;
  ok: boolean;
  error?: string;
  /** Set by the optimize action. */
  optimized?: Pick<OptimizeResult, "before" | "after" | "changes">;
}

/** Stored in YouTubeScheduleDecision.optimizeLog and shown on the card. */
export interface OptimizeLog {
  before: number;
  after: number;
  changes: string[];
  at: string;
  auto: boolean;
  /** The text before the first run, so it can always be put back. */
  original?: { title: string | null; description?: string | null; hashtags?: string | null; caption?: string; youtubeCaption?: string | null; thumbnailUrl: string | null };
}

type PostState = { id: string; workspaceId: string; status: string; scheduledAt: Date | null; jobId: string | null; title: string | null; caption: string; postformePostId: string | null; ytTargets: number; otherTargets: number; ytCaption: string | null; hasMedia: boolean };

async function loadPosts(ids: string[]): Promise<Map<string, PostState>> {
  const posts = await prisma.post.findMany({
    where: { id: { in: ids } },
    select: { id: true, workspaceId: true, status: true, scheduledAt: true, jobId: true, title: true, caption: true, postformePostId: true, targets: { select: { captionOverride: true, socialAccount: { select: { platform: true } } } }, _count: { select: { media: true } } },
  });
  return new Map(posts.map((post) => {
    const youtube = post.targets.filter((t) => t.socialAccount.platform === "YOUTUBE");
    return [post.id, { ...post, ytTargets: youtube.length, otherTargets: post.targets.length - youtube.length, ytCaption: youtube.map((t) => t.captionOverride?.trim()).find(Boolean) || null, hasMedia: post._count.media > 0 }];
  }));
}

/** Save the text YouTube receives. A post that also goes to other networks keeps its shared caption: only the YouTube copy changes. */
async function saveYoutubeCaption(post: PostState, caption: string) {
  if (post.otherTargets > 0) {
    await prisma.postTarget.updateMany({ where: { postId: post.id, socialAccount: { platform: "YOUTUBE" } }, data: { captionOverride: caption } });
    return;
  }
  await prisma.post.update({ where: { id: post.id }, data: { caption } });
  await prisma.postTarget.updateMany({ where: { postId: post.id, captionOverride: { not: null }, socialAccount: { platform: "YOUTUBE" } }, data: { captionOverride: caption } });
}

/** The snapshot from the first Optimize run, if there is one. */
function firstOriginal(log: unknown): OptimizeLog["original"] | undefined {
  return log && typeof log === "object" ? (log as Partial<OptimizeLog>).original : undefined;
}

const decisionData = (decision: Decision, actorId: string, note?: string): Prisma.YouTubeScheduleDecisionUncheckedUpdateInput => ({ decision, decidedAt: new Date(), decidedByUserId: actorId, ...(note !== undefined ? { note } : {}) });

async function upsertDecision(key: string, parsed: { kind: "feed" | "post"; id: string }, data: Prisma.YouTubeScheduleDecisionUncheckedUpdateInput) {
  await prisma.youTubeScheduleDecision.upsert({
    where: { slotKey: key },
    create: { ...(data as Prisma.YouTubeScheduleDecisionUncheckedCreateInput), slotKey: key, kind: parsed.kind, postId: parsed.kind === "post" ? parsed.id : null },
    update: data,
  });
}

async function feedSlots(): Promise<Map<string, EpisodeSlot>> {
  const result = await getYoutubeEpisodes();
  return new Map(result.ok ? result.feed.slots.map((slot) => [feedSlotKey(slot), slot]) : []);
}

/** Apply an Approve / Remove / Reset / Reschedule / Edit to feed episodes and Sozal posts. Never publishes anything. */
export async function applyAction(actorId: string, input: ActionInput, options: { auto?: boolean } = {}): Promise<ActionResult[]> {
  const keys = input.action === "edit" ? [input.key] : [...new Set(input.keys)];
  const parsedKeys = new Map(keys.map((key) => [key, parseKey(key)]));
  const slots = await feedSlots();
  const posts = await loadPosts([...parsedKeys.values()].filter((p): p is NonNullable<typeof p> => Boolean(p) && p!.kind === "post").map((p) => p.id));
  const decisions = await loadDecisions(keys);
  const results: ActionResult[] = [];

  const check = (key: string): { error: string } | { parsed: { kind: "feed" | "post"; id: string }; slot?: EpisodeSlot; post?: PostState } => {
    const parsed = parsedKeys.get(key);
    if (!parsed) return { error: "Unknown video." };
    if (parsed.kind === "feed") {
      const slot = slots.get(key);
      return slot ? { parsed, slot } : { error: "This episode is no longer in the feed." };
    }
    const post = posts.get(parsed.id);
    if (!post || post.ytTargets === 0) return { error: "This post is not a YouTube post." };
    return { parsed, post };
  };

  // Reschedule: one delta for the whole selection so spacing is kept.
  let delta: number | null = null;
  if (input.action === "reschedule") {
    const times: number[] = [];
    for (const key of keys) {
      const found = check(key);
      if ("error" in found) continue;
      const row = decisions.get(key);
      const at = found.post ? found.post.scheduledAt : row?.publishAtOverride ?? (found.slot ? new Date(found.slot.publishAtUtc) : null);
      if (at) times.push(at.getTime());
    }
    const request = input.request.mode === "set" ? { mode: "set" as const, at: parseBdtLocal(input.request.at) } : input.request;
    if (request.mode === "set" && !request.at) return keys.map((key) => ({ key, ok: false, error: "Pick a valid date and time." }));
    delta = rescheduleDelta(times, request as { mode: "shift"; days: number } | { mode: "set"; at: Date });
    if (delta === null || delta === 0) return keys.map((key) => ({ key, ok: false, error: "Nothing to change." }));
  }

  for (const key of keys) {
    const found = check(key);
    if ("error" in found) {
      results.push({ key, ok: false, error: found.error });
      continue;
    }
    const { parsed, slot, post } = found;
    try {
      if (input.action === "approve" || input.action === "reset" || input.action === "remove") {
        const decision = nextDecision(decisions.get(key)?.decision ?? "PENDING", input.action);
        const extra: Prisma.YouTubeScheduleDecisionUncheckedUpdateInput = {};
        if (post && input.action === "remove" && post.status === "SCHEDULED") {
          if (post.postformePostId) throw new Error("Already handed to the publisher.");
          // Unschedule cleanly: back to a draft, job cancelled, old date kept so Undo can restore it.
          await cancelPublish(post.jobId);
          await prisma.post.update({ where: { id: post.id }, data: { status: "DRAFT", scheduledAt: null, jobId: null } });
          extra.previousScheduledAt = post.scheduledAt;
        } else if (post && input.action === "remove" && !["DRAFT"].includes(post.status)) {
          throw new Error("Only scheduled or draft posts can be removed (this one is " + post.status.toLowerCase() + ").");
        }
        if (post && input.action === "reset") {
          const prev = decisions.get(key)?.previousScheduledAt ?? null;
          if (decisions.get(key)?.decision === "REMOVED" && prev && post.status === "DRAFT" && prev.getTime() > Date.now() + MIN_LEAD_MS) {
            await prisma.post.update({ where: { id: post.id }, data: { status: "SCHEDULED", scheduledAt: prev } });
            await schedulePostJob(post.id, prev);
          }
          extra.previousScheduledAt = null;
        }
        await upsertDecision(key, parsed, { ...decisionData(decision, actorId, "note" in input ? input.note : undefined), ...extra });
        await audit({ actorId, action: "youtube.schedule." + input.action, entityType: post ? "post" : "youtube_slot", entityId: post?.id ?? key, metadata: { key, decision } });
      } else if (input.action === "optimize") {
        const row = decisions.get(key);
        if (slot) {
          const item = feedItem(slot, row ? toDecisionView(row) : null);
          const siblingTitles = [...slots.values()].filter((other) => other.courseName === slot.courseName && feedSlotKey(other) !== key).map((other) => other.episodeName);
          const result = optimizeVideo({ title: item.title, description: item.description, hashtags: item.hashtags, thumbnailUrl: item.thumbnailUrl, customThumbnail: item.customThumbnail, course: item.course, episodeNumber: slot.episodeNumber, thumbnailAnalysis: await analyseThumbnail(item.thumbnailUrl), siblingTitles }, appUrl());
          const original = firstOriginal(row?.optimizeLog) ?? { title: row?.titleOverride ?? null, description: row?.descriptionOverride ?? null, hashtags: row?.hashtagsOverride ?? null, thumbnailUrl: row?.thumbnailUrlOverride ?? null };
          const log: OptimizeLog = { before: result.before, after: result.after, changes: [...result.changes, ...result.advice.map((note) => "Not fixed, needs you: " + note)], at: new Date().toISOString(), auto: Boolean(options.auto), original };
          await upsertDecision(key, parsed, {
            titleOverride: result.title !== slot.episodeName ? result.title : null,
            descriptionOverride: result.description.trim() || null,
            hashtagsOverride: result.hashtags.length ? result.hashtags.join(" ") : null,
            thumbnailUrlOverride: result.thumbnailUrl || null,
            optimizedAt: new Date(),
            optimizeLog: log as unknown as Prisma.InputJsonValue,
          });
          results.push({ key, ok: true, optimized: result });
        } else if (post) {
          if (!["DRAFT", "SCHEDULED"].includes(post.status) || post.postformePostId) throw new Error("This post can no longer be edited.");
          const current = splitCaption(post.ytCaption ?? post.caption);
          const thumb = row?.thumbnailUrlOverride ?? null;
          const result = optimizeVideo({ title: post.title ?? "", description: current.body, hashtags: current.hashtags, thumbnailUrl: thumb ?? (post.hasMedia ? "/thumb" : null), customThumbnail: Boolean(thumb), course: null, episodeNumber: null, keepThumbnail: true, thumbnailAnalysis: await analyseThumbnail(thumb) }, appUrl());
          const caption = joinCaption(result.description, result.hashtags);
          if (caption.length > 5000) throw new Error("The description is too long.");
          const original = firstOriginal(row?.optimizeLog) ?? { title: post.title, caption: post.caption, youtubeCaption: post.ytCaption, thumbnailUrl: thumb };
          const log: OptimizeLog = { before: result.before, after: result.after, changes: [...result.changes, ...result.advice.map((note) => "Not fixed, needs you: " + note)], at: new Date().toISOString(), auto: Boolean(options.auto), original };
          if (result.title !== post.title) await prisma.post.update({ where: { id: post.id }, data: { title: result.title.slice(0, 150) } });
          await saveYoutubeCaption(post, caption);
          await upsertDecision(key, parsed, { optimizedAt: new Date(), optimizeLog: log as unknown as Prisma.InputJsonValue });
          results.push({ key, ok: true, optimized: result });
        }
        await audit({ actorId, action: "youtube.schedule.optimize" + (options.auto ? ".auto" : ""), entityType: post ? "post" : "youtube_slot", entityId: post?.id ?? key, metadata: { key } });
        continue;
      } else if (input.action === "reschedule") {
        if (post) {
          if (post.status !== "SCHEDULED" || !post.scheduledAt) throw new Error("Only scheduled posts can be moved.");
          if (post.postformePostId) throw new Error("Already handed to the publisher.");
          const next = new Date(post.scheduledAt.getTime() + (delta as number));
          if (next.getTime() < Date.now() + MIN_LEAD_MS) throw new Error("That time is in the past.");
          await prisma.post.update({ where: { id: post.id }, data: { scheduledAt: next } });
          await schedulePostJob(post.id, next);
          await audit({ actorId, action: "youtube.schedule.reschedule", entityType: "post", entityId: post.id, metadata: { from: post.scheduledAt.toISOString(), to: next.toISOString() } });
        } else if (slot) {
          const base = decisions.get(key)?.publishAtOverride ?? new Date(slot.publishAtUtc);
          const next = new Date(base.getTime() + (delta as number));
          await upsertDecision(key, parsed, { publishAtOverride: next });
          await audit({ actorId, action: "youtube.schedule.reschedule", entityType: "youtube_slot", entityId: key, metadata: { to: next.toISOString() } });
        }
      } else {
        const edit = input as Extract<ActionInput, { action: "edit" }>;
        const publishAt = edit.publishAt ? parseBdtLocal(edit.publishAt) : null;
        if (edit.publishAt && !publishAt) throw new Error("Pick a valid date and time.");
        const hashtags = edit.hashtags ? edit.hashtags : undefined;
        if (post) {
          if (!["DRAFT", "SCHEDULED"].includes(post.status) || post.postformePostId) throw new Error("This post can no longer be edited.");
          const data: Prisma.PostUpdateInput = {};
          if (edit.title !== undefined && edit.title.trim()) data.title = edit.title.trim().slice(0, 150);
          if (edit.description !== undefined || hashtags) {
            const current = splitCaption(post.ytCaption ?? post.caption);
            const caption = joinCaption(edit.description !== undefined ? edit.description : current.body, hashtags ?? current.hashtags);
            if (caption.length > 5000) throw new Error("The description is too long.");
            await saveYoutubeCaption(post, caption);
          }
          if (Object.keys(data).length > 0) await prisma.post.update({ where: { id: post.id }, data });
          if (publishAt) {
            if (post.status !== "SCHEDULED") throw new Error("Only scheduled posts have a publish time to change.");
            if (publishAt.getTime() < Date.now() + MIN_LEAD_MS) throw new Error("That time is in the past.");
            await prisma.post.update({ where: { id: post.id }, data: { scheduledAt: publishAt } });
            await schedulePostJob(post.id, publishAt);
          }
          if (edit.thumbnailUrl !== undefined) await upsertDecision(key, parsed, { thumbnailUrlOverride: edit.thumbnailUrl?.trim() || null });
        } else {
          const data: Prisma.YouTubeScheduleDecisionUncheckedUpdateInput = {};
          if (edit.title !== undefined) data.titleOverride = edit.title.trim() || null;
          if (edit.description !== undefined) data.descriptionOverride = edit.description.trim() || null;
          if (hashtags) data.hashtagsOverride = hashtags.length ? hashtags.join(" ") : null;
          if (edit.thumbnailUrl !== undefined) data.thumbnailUrlOverride = edit.thumbnailUrl?.trim() || null;
          if (edit.publishAt !== undefined) data.publishAtOverride = publishAt;
          await upsertDecision(key, parsed, data);
        }
        await audit({ actorId, action: "youtube.schedule.edit", entityType: post ? "post" : "youtube_slot", entityId: post?.id ?? key, metadata: { fields: Object.keys(edit).filter((k) => k !== "action" && k !== "key") } });
      }
      results.push({ key, ok: true });
    } catch (error) {
      results.push({ key, ok: false, error: error instanceof Error ? error.message : "Failed." });
    }
  }
  return results;
}

/** Hashtags typed as free text -> clean list (shared with the API validator). */
export const cleanHashtags = (value: string[]) => parseHashtagInput(value.join(" "));

/** Titles that mark a post as an Agentic AI course episode. */
export const isAgenticPost = (title: string | null) => (title ? isAgenticAiTitle(title) : false);
