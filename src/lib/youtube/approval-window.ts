/**
 * "Approve 10 days ahead": pure rules for the approvals page and the daily reminder job.
 * No database and no "server-only" so it can be unit tested. The gate itself (approval.ts) is unchanged.
 */

export const APPROVAL_WINDOW_DAYS = 10;
export const LAST_WARNING_DAYS = 2;
/** The reminder goes out at this local hour (workspace timezone). */
export const REMINDER_HOUR = 9;
export const REMINDER_QUEUE = "youtube-approval-reminder";
/** Hourly, so every workspace timezone gets its own 09:00; the handler checks the local hour and dedupes per local date. */
export const REMINDER_CRON = "0 * * * *";

const DAY_MS = 86_400_000;

export interface WindowItem {
  key: string;
  title: string;
  publishAt: string | null;
  decision: "PENDING" | "APPROVED" | "REMOVED";
}

/** True when the slot is still ahead of us and no more than `days` away. */
export function isInWindow(publishAt: string | Date | null | undefined, now: Date, days = APPROVAL_WINDOW_DAYS): boolean {
  if (!publishAt) return false;
  const at = new Date(publishAt).getTime();
  if (Number.isNaN(at)) return false;
  return at > now.getTime() && at <= now.getTime() + days * DAY_MS;
}

/** Items due in the next 10 days that are not approved. Removed items are a decision already made, so they are left out. */
export function pendingInWindow<T extends WindowItem>(items: readonly T[], now: Date, days = APPROVAL_WINDOW_DAYS): T[] {
  return items
    .filter((item) => item.decision === "PENDING" && isInWindow(item.publishAt, now, days))
    .sort((a, b) => (a.publishAt ?? "").localeCompare(b.publishAt ?? "") || a.key.localeCompare(b.key));
}

/** Still unapproved with the slot 2 days away or closer: the "last warning" set. */
export function lastWarningItems<T extends WindowItem>(items: readonly T[], now: Date): T[] {
  return pendingInWindow(items, now, LAST_WARNING_DAYS);
}

/** The local hour (0-23) of `now` in `timeZone`; falls back to UTC for an invalid zone. */
export function localHour(now: Date, timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hour12: false }).formatToParts(now);
    const hour = Number(parts.find((part) => part.type === "hour")?.value);
    return hour === 24 ? 0 : hour;
  } catch {
    return now.getUTCHours();
  }
}

export function isReminderHour(now: Date, timeZone: string): boolean {
  return localHour(now, timeZone) === REMINDER_HOUR;
}

/** Group items by calendar day in `timeZone` (YYYY-MM-DD), days ascending, items in time order. */
export function groupByDay<T extends { publishAt: string | null }>(items: readonly T[], timeZone: string): Array<{ day: string; items: T[] }> {
  const fmt = (iso: string) => {
    try {
      return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
    } catch {
      return iso.slice(0, 10);
    }
  };
  const groups = new Map<string, T[]>();
  for (const item of items) {
    if (!item.publishAt) continue;
    const day = fmt(item.publishAt);
    groups.set(day, [...(groups.get(day) ?? []), item]);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, list]) => ({ day, items: list }));
}

/** Idempotency claim keys (stored as AppSetting rows, created once). */
export const reminderClaimKey = (userId: string, localDay: string) => `ytApproval.reminder:${userId}:${localDay}`;
export const warningClaimKey = (itemKey: string, publishAt: string) => `ytApproval.warning:${itemKey}:${publishAt}`;
