/** Pure rules for the Dashboard (what went out today and yesterday). Unit tested. */
import { shiftDayKey, dayKey, zonedInputToUtc } from "@/lib/time";

export type DayWindow = { key: string; start: Date; end: Date };

/** Today and yesterday as [start, end) instants, by the calendar day in `timeZone`. */
export function recapWindows(now: Date, timeZone: string): { today: DayWindow; yesterday: DayWindow } {
  const today = dayKey(now, timeZone);
  const yesterday = shiftDayKey(today, -1, timeZone);
  const start = (key: string) => zonedInputToUtc(`${key}T00:00`, timeZone);
  return {
    today: { key: today, start: start(today), end: start(shiftDayKey(today, 1, timeZone)) },
    yesterday: { key: yesterday, start: start(yesterday), end: start(today) },
  };
}

type RecapPost = { status: string; publishedAt: Date | null; scheduledAt: Date | null; targets: { status: string }[] };

/** When it went out, or was due. */
export function recapTime(post: Pick<RecapPost, "publishedAt" | "scheduledAt">): Date | null {
  return post.publishedAt ?? post.scheduledAt;
}

/**
 * "sent": at least one network took it (a Quora reminder counts as handled).
 * "failed": tried, and no network took it. "sending": due, still waiting on the networks.
 */
export function recapOutcome(post: RecapPost, now: Date): "sent" | "failed" | "sending" | null {
  if (post.targets.some((target) => target.status === "PUBLISHED" || target.status === "REMINDED")) return "sent";
  if (post.status === "PUBLISHED" || post.status === "PARTIAL") return "sent";
  if (post.status === "FAILED") return "failed";
  if (post.status === "PUBLISHING" && post.scheduledAt && post.scheduledAt <= now) return "sending";
  return null;
}

/** Posts of one day, newest first. */
export function postsInWindow<T extends Pick<RecapPost, "publishedAt" | "scheduledAt">>(posts: T[], window: DayWindow): T[] {
  return posts
    .filter((post) => {
      const at = recapTime(post);
      return at !== null && at >= window.start && at < window.end;
    })
    .sort((a, b) => recapTime(b)!.getTime() - recapTime(a)!.getTime());
}
