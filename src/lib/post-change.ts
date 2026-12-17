/** Pure rules for the "Change" popover on a post (unit tested). */
import { acceptsMedia } from "@/lib/auto-target-rules";
import type { SocialPlatform } from "@prisma/client";

/** A post can be changed in place only while it is a draft or waiting in the queue. */
export const CHANGEABLE_STATUSES = ["DRAFT", "SCHEDULED"] as const;

export function isChangeable(status: string) {
  return (CHANGEABLE_STATUSES as readonly string[]).includes(status);
}

export type VariantSource = { caption: string; targets: { captionOverride: string | null; platform: string }[] };
export type CaptionVariant = { text: string; label: string };

const GIF_FILE_PLATFORMS = new Set<string>(["X", "FACEBOOK", "PINTEREST"]);

/** The caption as saved, then each distinct platform version, so the owner can switch between them. */
export function captionVariants(post: VariantSource): CaptionVariant[] {
  const seen = new Set<string>();
  const out: CaptionVariant[] = [];
  const push = (text: string, label: string) => {
    const clean = text.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    out.push({ text: clean, label });
  };
  push(post.caption, "Main caption");
  for (const target of post.targets) if (target.captionOverride) push(target.captionOverride, `${target.platform} version`);
  return out;
}

export type FormatSwitch = { to: "GIF" | "REEL"; allowed: boolean; reason?: string; output: "gif" | "loop-mp4" | "reel-mp4" };

/**
 * GIF <-> Reel. A GIF file is only posted to networks that take GIF files (X, Facebook, Pinterest); everywhere
 * else the same loop goes out as an MP4. A Reel is an MP4, so every network in the post must accept video.
 */
export function formatSwitch(to: "GIF" | "REEL", platforms: string[]): FormatSwitch {
  if (platforms.length === 0) return { to, allowed: false, reason: "Add an account first.", output: to === "GIF" ? "loop-mp4" : "reel-mp4" };
  if (to === "REEL") {
    const bad = platforms.filter((platform) => !acceptsMedia(platform as SocialPlatform, "VIDEO"));
    return bad.length
      ? { to, allowed: false, reason: `${bad.join(", ")} can't take a video.`, output: "reel-mp4" }
      : { to, allowed: true, output: "reel-mp4" };
  }
  const bad = platforms.filter((platform) => !acceptsMedia(platform as SocialPlatform, "IMAGE") && !acceptsMedia(platform as SocialPlatform, "VIDEO"));
  if (bad.length) return { to, allowed: false, reason: `${bad.join(", ")} can't take this.`, output: "loop-mp4" };
  return { to, allowed: true, output: platforms.every((platform) => GIF_FILE_PLATFORMS.has(platform)) ? "gif" : "loop-mp4" };
}

/** Read the current format from a post's media (autopilot names its files .gif, -loop.mp4 and -reel.mp4). */
export function currentFormat(media: { filename: string; contentType: string; kind: string }[]): "GIF" | "REEL" | "OTHER" {
  const first = media[0];
  if (!first) return "OTHER";
  if (first.contentType === "image/gif" || /\.gif$/i.test(first.filename) || /-loop\.mp4$/i.test(first.filename)) return "GIF";
  if (first.kind === "VIDEO") return "REEL";
  return "OTHER";
}

export type ChangeRecord = { id: string; action: string; metadata: unknown; createdAt: Date };

/** The newest change that has not been undone, or null. Undo entries cancel the change they name. */
export function lastUndoableChange<T extends ChangeRecord>(records: T[]): T | null {
  const sorted = [...records].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const undone = new Set<string>();
  for (const record of sorted) {
    const meta = (record.metadata ?? {}) as { undoOf?: string };
    if (record.action === "post.change.undo" && meta.undoOf) undone.add(meta.undoOf);
  }
  return sorted.find((record) => record.action === "post.change" && !undone.has(record.id)) ?? null;
}

/** Split a caption into a hook, up to `max` supporting lines, for a re-rendered creative. */
export function creativeFromCaption(caption: string, title: string | null, max: number) {
  const sentences = caption
    .replace(/#[\p{L}\p{N}_]+/gu, "")
    .replace(/https?:\/\/\S+/g, "")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const hook = (title?.trim() || sentences[0] || "").slice(0, 60);
  const rest = (title?.trim() ? sentences : sentences.slice(1)).slice(0, max);
  return { hook, scenes: rest.map((sentence) => ({ heading: sentence.slice(0, 48), body: "" })) };
}
