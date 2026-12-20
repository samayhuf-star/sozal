/**
 * Samay Approval Gate for the YouTube Schedule. Pure rules (unit tested); the database side is in decisions.ts.
 *
 * Every video starts PENDING. Nothing goes to YouTube unless its decision is APPROVED.
 */
import type { EpisodeSlot } from "@/lib/youtube/episode-feed";

export type Decision = "PENDING" | "APPROVED" | "REMOVED";
export type DecisionAction = "approve" | "remove" | "reset";

export const GATE_FAILURE_REASON = "Waiting for Samay's approval. Approve this video on the YouTube Schedule page, then retry.";

export const DEFAULT_DECISION: Decision = "PENDING";

/** Approve and Remove can be applied from any state; reset always returns to PENDING. */
export function nextDecision(_current: Decision, action: DecisionAction): Decision {
  return action === "approve" ? "APPROVED" : action === "remove" ? "REMOVED" : "PENDING";
}

export function decisionOf(map: ReadonlyMap<string, { decision: Decision }>, key: string): Decision {
  return map.get(key)?.decision ?? DEFAULT_DECISION;
}

/** The only state that lets a video go out. */
export function mayPublish(decision: Decision | null | undefined): boolean {
  return decision === "APPROVED";
}

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

export function feedSlotKey(slot: Pick<EpisodeSlot, "courseName" | "episodeNumber" | "dayIndex">): string {
  return "feed:" + slug(slot.courseName) + ":" + (slot.episodeNumber ?? "d" + slot.dayIndex);
}

export function postSlotKey(postId: string): string {
  return "post:" + postId;
}

export function parseKey(key: string): { kind: "feed" | "post"; id: string } | null {
  const match = /^(feed|post):(.{1,120})$/.exec(key);
  return match ? { kind: match[1] as "feed" | "post", id: match[2] } : null;
}

/** Agentic AI course episodes are not part of the YouTube Schedule. */
export function isAgenticAiEpisode(slot: Pick<EpisodeSlot, "courseName" | "episodeName">): boolean {
  return /agentic/i.test(slot.courseName) || /agentic ai/i.test(slot.episodeName);
}

export function isAgenticAiTitle(title: string): boolean {
  return /agentic ai/i.test(title);
}

/**
 * Split a post's YouTube targets into the ones that may be sent now and the ones held back.
 * Non-YouTube targets are never held.
 */
export function partitionForGate<T extends { id: string; platform: string }>(targets: T[], approved: boolean): { allowed: T[]; held: T[] } {
  if (approved) return { allowed: targets, held: [] };
  return { allowed: targets.filter((target) => target.platform !== "YOUTUBE"), held: targets.filter((target) => target.platform === "YOUTUBE") };
}

/** "YYYY-MM-DDTHH:mm" typed in the page is Asia/Dhaka (BDT, UTC+6). */
export function parseBdtLocal(text: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text)) return null;
  const date = new Date(text + ":00+06:00");
  return Number.isNaN(date.getTime()) ? null : date;
}

export function toBdtLocal(date: Date | string | null): string {
  if (!date) return "";
  const value = new Date(date);
  if (Number.isNaN(value.getTime())) return "";
  return new Date(value.getTime() + 6 * 3600 * 1000).toISOString().slice(0, 16);
}

/** Bulk reschedule: move every selected video by the same delta so daily spacing is kept. */
export function rescheduleDelta(times: number[], request: { mode: "shift"; days: number } | { mode: "set"; at: Date }): number | null {
  if (times.length === 0) return null;
  if (request.mode === "shift") return Number.isFinite(request.days) ? Math.round(request.days * 86_400_000) : null;
  return request.at.getTime() - Math.min(...times);
}

export interface Overrides {
  title?: string | null;
  description?: string | null;
  hashtags?: string[] | null;
  thumbnailUrl?: string | null;
  publishAt?: string | null;
}

/** An override only counts when it was actually set; empty strings clear it. */
export function applyOverrides<T extends { title: string; description: string; hashtags: string[]; thumbnailUrl: string | null; publishAt: string | null }>(base: T, overrides: Overrides): T & { edited: boolean; customThumbnail: boolean } {
  const title = overrides.title?.trim() ? overrides.title.trim() : base.title;
  const description = overrides.description !== null && overrides.description !== undefined && overrides.description.trim() !== "" ? overrides.description : base.description;
  const hashtags = overrides.hashtags ? overrides.hashtags : base.hashtags;
  const thumbnailUrl = overrides.thumbnailUrl?.trim() ? overrides.thumbnailUrl.trim() : base.thumbnailUrl;
  const publishAt = overrides.publishAt ? overrides.publishAt : base.publishAt;
  const edited = Boolean(overrides.title?.trim() || (overrides.description ?? "").trim() || overrides.hashtags || overrides.thumbnailUrl?.trim() || overrides.publishAt);
  return { ...base, title, description, hashtags, thumbnailUrl, publishAt, edited, customThumbnail: Boolean(overrides.thumbnailUrl?.trim()) };
}

/** Description without hashtag-only lines, plus every hashtag found in the caption. */
export function splitCaption(caption: string): { body: string; hashtags: string[] } {
  const tags: string[] = [];
  const keep: string[] = [];
  for (const line of caption.split(/\r?\n/)) {
    const found = line.match(/#[\p{L}\p{N}_]+/gu) ?? [];
    for (const tag of found) if (!tags.some((t) => t.toLowerCase() === tag.slice(1).toLowerCase())) tags.push(tag.slice(1));
    if (found.length > 0 && line.replace(/#[\p{L}\p{N}_]+/gu, "").trim() === "") continue;
    keep.push(line);
  }
  return { body: keep.join("\n").replace(/\n{3,}/g, "\n\n").trim(), hashtags: tags };
}

/** Rebuild a caption from the edited description and hashtags (hashtags go on their own last line). */
export function joinCaption(body: string, hashtags: string[]): string {
  const tags = hashtags.map((tag) => "#" + tag.replace(/^#+/, "")).join(" ");
  return [body.trim(), tags].filter(Boolean).join("\n\n");
}
