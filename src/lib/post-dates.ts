/** Pure date rules for where a post belongs on Calendar, Next 30 days, Stats and Analytics (unit tested). */

export type DatedPost = {
  status: string;
  publishedAt: Date | null;
  scheduledAt: Date | null;
  createdAt?: Date | null;
  updatedAt?: Date | null;
};

const LIVE = new Set(["PUBLISHED", "PARTIAL"]);

export function isLiveStatus(status: string) {
  return LIVE.has(status);
}

/**
 * Published posts sit on publishedAt. scheduledAt is only a fallback when publishedAt is
 * missing, and then only if it is not in the future (a post that went out early must never
 * appear on a future date); otherwise the last update time is the best record of when it went out.
 * Everything else sits on its scheduled time, or its creation time when undated.
 */
export function effectiveDate(post: DatedPost, now: Date = new Date()): Date | null {
  if (isLiveStatus(post.status)) {
    if (post.publishedAt) return post.publishedAt;
    if (post.scheduledAt && post.scheduledAt.getTime() <= now.getTime()) return post.scheduledAt;
    return post.updatedAt ?? post.createdAt ?? post.scheduledAt;
  }
  return post.scheduledAt ?? post.createdAt ?? null;
}

/** Prisma `where` that finds posts whose effectiveDate falls in [start, end). */
export function effectiveDateWhere(start: Date, end: Date, now: Date = new Date()) {
  const range = { gte: start, lt: end };
  return {
    OR: [
      { status: { in: ["PUBLISHED", "PARTIAL"] as ("PUBLISHED" | "PARTIAL")[] }, publishedAt: range },
      { status: { in: ["PUBLISHED", "PARTIAL"] as ("PUBLISHED" | "PARTIAL")[] }, publishedAt: null, scheduledAt: { ...range, lte: now } },
      { status: { in: ["PUBLISHED", "PARTIAL"] as ("PUBLISHED" | "PARTIAL")[] }, publishedAt: null, scheduledAt: { gt: now }, updatedAt: range },
      { status: { notIn: ["PUBLISHED", "PARTIAL"] as ("PUBLISHED" | "PARTIAL")[] }, scheduledAt: range },
      { status: { notIn: ["PUBLISHED", "PARTIAL"] as ("PUBLISHED" | "PARTIAL")[] }, scheduledAt: null, createdAt: range },
    ],
  };
}

/** Upcoming (Next 30 days) only counts items still waiting to go out: queued, or handed to Post for Me for later. */
export const UPCOMING_STATUSES = ["SCHEDULED", "PUBLISHING"] as const;

export function isUpcoming(post: DatedPost, now: Date, horizon: Date) {
  if (!(UPCOMING_STATUSES as readonly string[]).includes(post.status)) return false;
  if (post.publishedAt) return false;
  if (!post.scheduledAt) return false;
  return post.scheduledAt.getTime() >= now.getTime() && post.scheduledAt.getTime() < horizon.getTime();
}
