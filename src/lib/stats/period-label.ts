/** Pure text for "no posts in this window" states: says what the window was and when the account last posted (unit tested). */

import { VIEWS_LABEL_TEXT } from "@/lib/views-label";

const DASH = "\u2013";

export type PostHistory = {
  /** Latest dated post (not in the future), or null. */
  lastPostAt: Date | null;
  /** True when the account has posts whose date is unknown (X and Pinterest feeds often omit it). */
  hasUndated: boolean;
};

export const NO_HISTORY: PostHistory = { lastPostAt: null, hasUndated: false };

/** Latest dated post and undated flag per account, from the same post set Stats/Analytics already use. */
export function postHistoryByAccount(posts: { accountId: string; postedAt: Date | null }[], now = new Date()) {
  const map = new Map<string, PostHistory>();
  for (const post of posts) {
    const entry = map.get(post.accountId) ?? { lastPostAt: null, hasUndated: false };
    if (!post.postedAt || !Number.isFinite(post.postedAt.getTime())) entry.hasUndated = true;
    else if (post.postedAt.getTime() <= now.getTime() && (!entry.lastPostAt || post.postedAt > entry.lastPostAt)) entry.lastPostAt = post.postedAt;
    map.set(post.accountId, entry);
  }
  return map;
}

/** Combine several accounts' histories (for whole-page empty states). */
export function mergeHistory(items: PostHistory[]): PostHistory {
  return items.reduce<PostHistory>(
    (all, item) => ({ lastPostAt: item.lastPostAt && (!all.lastPostAt || item.lastPostAt > all.lastPostAt) ? item.lastPostAt : all.lastPostAt, hasUndated: all.hasUndated || item.hasUndated }),
    { lastPostAt: null, hasUndated: false },
  );
}

function parts(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return { y, m, d };
}

const monthName = (m: number) => new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2000, m - 1, 1)));

function dayKeyIn(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** "Dec 6", or "Dec 6, 2025" when the year differs from the current one. */
export function formatDay(date: Date, timeZone: string, now = new Date()) {
  const { y, m, d } = parts(dayKeyIn(date, timeZone));
  const currentYear = parts(dayKeyIn(now, timeZone)).y;
  return `${monthName(m)} ${d}${y === currentYear ? "" : `, ${y}`}`;
}

/** "Dec 18", "Dec 12–18", "Nov 28–Dec 4" (days are YYYY-MM-DD keys in the brand's zone). */
export function formatWindow(from: string, to: string, now = new Date(), timeZone = "UTC") {
  const a = parts(from);
  const b = parts(to);
  const currentYear = parts(dayKeyIn(now, timeZone)).y;
  const yearSuffix = (y: number) => (y === currentYear ? "" : `, ${y}`);
  if (from === to) return `${monthName(a.m)} ${a.d}${yearSuffix(a.y)}`;
  if (a.y === b.y && a.m === b.m) return `${monthName(a.m)} ${a.d}${DASH}${b.d}${yearSuffix(a.y)}`;
  if (a.y === b.y) return `${monthName(a.m)} ${a.d}${DASH}${monthName(b.m)} ${b.d}${yearSuffix(a.y)}`;
  return `${monthName(a.m)} ${a.d}, ${a.y}${DASH}${monthName(b.m)} ${b.d}, ${b.y}`;
}

/**
 * Label for an account (or whole view) with 0 posts in the window.
 * - last dated post before the window: "No posts Dec 12–18 · last post Dec 6"
 * - no dated post at all and no undated posts: "No posts yet"
 * - undated posts exist and nothing dated: the old wording (we can't claim "yet")
 */
export function emptyPeriodLabel(input: { from: string; to: string; start: Date; timeZone: string; history: PostHistory; now?: Date }) {
  const now = input.now ?? new Date();
  const { lastPostAt, hasUndated } = input.history;
  if (!lastPostAt) return hasUndated ? VIEWS_LABEL_TEXT.no_posts : "No posts yet";
  const base = `No posts ${formatWindow(input.from, input.to, now, input.timeZone)}`;
  // A last post after the window (looking at a past window) says nothing useful about why it's empty.
  if (lastPostAt.getTime() >= input.start.getTime()) return base;
  return `${base} \u00b7 last ${hasUndated ? "dated " : ""}post ${formatDay(lastPostAt, input.timeZone, now)}`;
}

/** 30d (preferred) or 90d when the empty view has dated posts in that wider window; null when neither helps. */
export function broaderRangeHint(input: { currentKey: string; currentDays: number; ranges: { key: "30d" | "90d"; days: number; start: Date; end: Date }[]; postDates: (Date | null)[] }) {
  for (const candidate of input.ranges) {
    if (candidate.key === input.currentKey || candidate.days <= input.currentDays) continue;
    if (input.postDates.some((date) => date && date >= candidate.start && date < candidate.end)) return candidate.key;
  }
  return null;
}
