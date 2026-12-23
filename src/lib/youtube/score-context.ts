/**
 * Real-data inputs for the Video Post Score: the owner's 1-10 rating and how similar past
 * YouTube videos actually did. Only numbers that exist are used; nothing is estimated here.
 */
import type { SimilarPerformance } from "@/lib/youtube/post-score";

export interface PastVideo {
  title: string;
  views: number;
  likes: number | null;
}

const STOP = new Set([
  "the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "your", "you", "is", "are", "how", "why",
  "what", "my", "this", "that", "it", "at", "by", "from", "per", "via", "vs", "into", "about", "ep", "episode", "part",
  "lesson", "day", "free", "watch", "new", "get", "build", "samay",
]);

export function titleKeywords(title: string): string[] {
  const words = title
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 3 && !STOP.has(word) && !/^\d+$/.test(word));
  return [...new Set(words)];
}

/** Past videos sharing at least two title keywords (or one, for very short titles) count as similar. */
export function isSimilar(a: string, b: string): boolean {
  const left = titleKeywords(a);
  const right = new Set(titleKeywords(b));
  const shared = left.filter((word) => right.has(word)).length;
  return shared >= (Math.min(left.length, right.size) <= 2 ? 1 : 2);
}

/**
 * Similar-video performance against the channel average. Returns null when there are fewer than
 * 3 past videos with views (no yardstick) or no similar video at all: the score then leaves the
 * part out instead of guessing.
 */
export function similarPerformanceFor(title: string, history: PastVideo[]): SimilarPerformance | null {
  const withViews = history.filter((video) => Number.isFinite(video.views) && video.views >= 0);
  if (withViews.length < 3) return null;
  const similar = withViews.filter((video) => video.title.trim() && video.title.trim() !== title.trim() && isSimilar(title, video.title));
  if (similar.length === 0) return null;
  const avg = (values: number[]) => values.reduce((total, value) => total + value, 0) / values.length;
  const likes = similar.map((video) => video.likes).filter((value): value is number => value != null);
  return {
    similarCount: similar.length,
    avgViews: Math.round(avg(similar.map((video) => video.views))),
    avgLikes: likes.length ? Math.round(avg(likes) * 10) / 10 : null,
    channelAvgViews: Math.max(1, Math.round(avg(withViews.map((video) => video.views)))),
  };
}
