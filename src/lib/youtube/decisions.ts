import "server-only";

import type { Prisma } from "@prisma/client";

import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { cancelPublish } from "@/lib/jobs/queue";
import { schedulePostJob } from "@/lib/publishing";
import { feedSlotKey, isAgenticAiTitle, joinCaption, nextDecision, parseBdtLocal, parseKey, rescheduleDelta, splitCaption, type Decision, type DecisionAction } from "@/lib/youtube/approval";
import { getYoutubeEpisodes, type EpisodeSlot } from "@/lib/youtube/episode-feed";
import { parseHashtagInput } from "@/lib/youtube/post-score";

const MIN_LEAD_MS = 60_000;

export type DecisionRow = Awaited<ReturnType<typeof prisma.youTubeScheduleDecision.findMany>>[number];

export async function loadDecisions(keys?: string[]): Promise<Map<string, DecisionRow>> {
  const rows = keys ? await prisma.youTubeScheduleDecision.findMany({ where: { slotKey: { in: keys } } }) : await prisma.youTubeScheduleDecision.findMany();
  return new Map(rows.map((row) => [row.slotKey, row]));
}

export type ActionInput =
  | { action: DecisionAction; keys: string[]; note?: string }
  | { action: "reschedule"; keys: string[]; request: { mode: "shift"; days: number } | { mode: "set"; at: string } }
  | { action: "edit"; key: string; title?: string; description?: string; hashtags?: string[]; thumbnailUrl?: string | null; publishAt?: string | null };

export interface ActionResult {
  key: string;
  ok: boolean;
  error?: string;
}

type PostState = { id: string; workspaceId: string; status: string; scheduledAt: Date | null; jobId: string | null; title: string | null; caption: string; postformePostId: string | null; ytTargets: number };

async function loadPosts(ids: string[]): Promise<Map<string, PostState>> {
  const posts = await prisma.post.findMany({
    where: { id: { in: ids } },
    select: { id: true, workspaceId: true, status: true, scheduledAt: true, jobId: true, title: true, caption: true, postformePostId: true, targets: { select: { socialAccount: { select: { platform: true } } } } },
  });
  return new Map(posts.map((post) => [post.id, { ...post, ytTargets: post.targets.filter((t) => t.socialAccount.platform === "YOUTUBE").length }]));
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
export async function applyAction(actorId: string, input: ActionInput): Promise<ActionResult[]> {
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
            const current = splitCaption(post.caption);
            const caption = joinCaption(edit.description !== undefined ? edit.description : current.body, hashtags ?? current.hashtags);
            if (caption.length > 5000) throw new Error("The description is too long.");
            data.caption = caption;
            // A YouTube-specific caption on the target is what YouTube receives, so keep it in step.
            await prisma.postTarget.updateMany({ where: { postId: post.id, captionOverride: { not: null }, socialAccount: { platform: "YOUTUBE" } }, data: { captionOverride: caption } });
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
