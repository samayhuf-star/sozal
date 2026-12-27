/** Pure Queue rules (unit tested): what the Queue shows, how it is grouped, and how dismiss / delete / retry behave. */

export type QueueSection = "upcoming" | "undated" | "past";

export type QueuePostLike = {
  status: string;
  scheduledAt: Date | null;
  dismissedAt?: Date | null;
};

/** Prisma `where` for the Queue: dismissed and published posts never show here (published ones live in Post history). */
export function queueWhere(workspaceIds: string[]) {
  return {
    workspaceId: { in: workspaceIds },
    dismissedAt: null,
    status: { not: "PUBLISHED" as const },
  };
}

/** Same rules as `queueWhere`, for in-memory checks. */
export function isInQueue(post: QueuePostLike) {
  return !post.dismissedAt && post.status !== "PUBLISHED";
}

/**
 * upcoming: dated DRAFT, SCHEDULED, or PUBLISHING handed off for a future time.
 * undated: DRAFT with no date.
 * past: FAILED, PARTIAL, and anything not published whose time has passed.
 */
export function queueSection(post: QueuePostLike, now: number): QueueSection {
  if (post.status === "FAILED" || post.status === "PARTIAL") return "past";
  if (post.status === "DRAFT" && !post.scheduledAt) return "undated";
  if (!post.scheduledAt) return "past";
  const future = post.scheduledAt.getTime() > now;
  return future ? "upcoming" : "past";
}

const SECTION_RANK: Record<QueueSection, number> = { upcoming: 0, undated: 1, past: 2 };

/** Upcoming first (soonest first), then undated drafts, then failed/past (most recent first). */
export function sortQueue<T extends QueuePostLike & { updatedAt?: Date }>(posts: T[], now: number): T[] {
  const time = (post: T) => post.scheduledAt?.getTime() ?? post.updatedAt?.getTime() ?? 0;
  return [...posts].sort((a, b) => {
    const sa = queueSection(a, now);
    const sb = queueSection(b, now);
    if (sa !== sb) return SECTION_RANK[sa] - SECTION_RANK[sb];
    if (sa === "upcoming") return time(a) - time(b);
    if (sa === "past") return time(b) - time(a);
    return (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0);
  });
}

/** Posts that can be dismissed from the Queue. */
export const DISMISSABLE_STATUSES = ["DRAFT", "SCHEDULED", "FAILED", "PARTIAL"] as const;

export function canDismiss(status: string) {
  return (DISMISSABLE_STATUSES as readonly string[]).includes(status);
}

/**
 * Dismiss only hides the post from the Queue. Status, targets, schedule and published history stay as they are,
 * so a PARTIAL post keeps its live targets and a dated draft keeps its date for Post history.
 */
export function dismissData(now: Date) {
  return { dismissedAt: now, jobId: null as string | null, approvedAt: null as Date | null };
}

/** Deleting is only possible for posts nothing was ever sent for; the rest are dismissed instead. */
export function deleteMode(post: { status: string; postformePostId: string | null }): "delete" | "dismiss" | "blocked" {
  if (post.status === "PUBLISHED" || post.status === "PUBLISHING") return "blocked";
  if (post.status === "PARTIAL" || post.postformePostId) return "dismiss";
  return "delete";
}

export type RetryTarget = {
  status: string;
  socialAccount: { health: string; displayName: string; username?: string | null; platform: string };
};

/**
 * If every failed/pending target sits on a DISCONNECTED account, retrying can never work: return a message
 * telling the user which account to reconnect. Returns null when a retry has a chance.
 */
export function reconnectBlock(targets: RetryTarget[], platformLabel: (platform: string) => string): string | null {
  const open = targets.filter((target) => target.status === "FAILED" || target.status === "PENDING");
  if (open.length === 0) return null;
  if (!open.every((target) => target.socialAccount.health === "DISCONNECTED")) return null;
  const first = open[0].socialAccount;
  const name = first.displayName || first.username || "account";
  const more = open.length > 1 ? ` (and ${open.length - 1} more)` : "";
  return `Reconnect ${platformLabel(first.platform)} (${name})${more} in Accounts before retrying.`;
}
