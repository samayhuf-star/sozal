/**
 * Content Marketing schedule: reads the public, read-only feed behind https://home.esamay.live/content-marketing/
 * (data.json) and lays the drafts out on a 30 day calendar. Sozal never writes to that site.
 *
 * The feed has no per-draft dates while its scheduler is paused, so each draft is projected onto a day from the feed's
 * own posting plan and limits (max posts/day per community). If a draft ever carries a real date
 * (scheduled_for / scheduled_at / date), that date is used instead and marked "feed".
 */

export const FEED_URL = "https://home.esamay.live/content-marketing/data.json";
export const PAGE_URL = "https://home.esamay.live/content-marketing/";
export const CALENDAR_DAYS = 30;
const CACHE_MS = 5 * 60 * 1000;
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const MAX_PER_DAY = 4;

export interface CmApp {
  id: string;
  name: string;
  short: string;
  appStoreUrl: string | null;
}

export interface CmItem {
  id: string;
  appId: string;
  appName: string;
  platform: string;
  /** Platform family used for filtering and badges: Reddit, AlternativeTo, Indie Hackers, ... */
  group: string;
  kind: string;
  title: string;
  body: string;
  firstComment: string;
  destinationUrl: string | null;
  status: string;
  readiness: string;
  notes: string;
  /** YYYY-MM-DD (Asia/Dhaka) or null when the draft is on hold. */
  date: string | null;
  dateSource: "feed" | "projected" | "hold";
  holdReason: string | null;
}

export interface CmDay {
  date: string;
  weekday: number;
  items: CmItem[];
}

export interface CmPlan {
  title: string;
  startDate: string;
  endDate: string;
  days: CmDay[];
  /** Drafts with no date (on hold) or past the 30 day window. */
  unscheduled: CmItem[];
  totalDrafts: number;
  scheduledInWindow: number;
  scheduler: { paused: boolean; reason: string; maxPerDayPerCommunity: number; activeHours: string; dispatch: string };
  postingPlan: string;
  caveats: string;
  feedSyncedAt: string | null;
  apps: CmApp[];
  platforms: string[];
}

export type CmResult =
  | { ok: true; plan: CmPlan; fetchedAt: string; stale: boolean; warning: string | null; sourceUrl: string }
  | { ok: false; error: string; fetchedAt: string; sourceUrl: string };

type Json = Record<string, unknown>;

const str = (value: unknown, fallback = "") => (typeof value === "string" ? value : fallback);
const rec = (value: unknown): Json => (value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {});
const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export function platformGroup(platform: string): string {
  const p = platform.toLowerCase();
  if (p.startsWith("r/") || p.includes("reddit")) return "Reddit";
  if (p.includes("alternativeto")) return "AlternativeTo";
  if (p.includes("indie hackers")) return "Indie Hackers";
  if (p.includes("product hunt")) return "Product Hunt";
  if (p.includes("macrumors") || p.includes("appadvice")) return "Forums";
  if (p.includes("blog") || p.includes("article")) return "Blog";
  if (p.includes("linkedin")) return "LinkedIn";
  if (p.includes("quora")) return "Quora";
  if (p.includes("facebook")) return "Facebook Groups";
  if (p === "x" || p.includes("twitter")) return "X";
  return "Other";
}

/** Today's date as YYYY-MM-DD in Asia/Dhaka (UTC+6, no DST). */
export function dhakaDate(now: Date): string {
  return new Date(now.getTime() + DHAKA_OFFSET_MS).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function weekday(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function feedDate(raw: Json): string | null {
  for (const key of ["scheduled_for", "scheduled_at", "scheduled_date", "date"]) {
    const value = str(raw[key]);
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(value);
    if (!match) continue;
    // A timestamp with a time part is converted to its Asia/Dhaka calendar day.
    if (value.length > 10) {
      const parsed = new Date(value);
      if (!Number.isNaN(parsed.getTime())) return dhakaDate(parsed);
    }
    return match[1];
  }
  return null;
}

function primaryRank(platform: string, group: string): number {
  if (group === "Reddit") return 0;
  if (group === "Blog") return 1;
  if (group === "Indie Hackers") return 2;
  if (group === "AlternativeTo") return 3;
  return 2;
}

/** App order from the feed's posting plan text ("Day 1: Klenzer ... Day 2: Scanwise ..."). Unmentioned apps keep feed order, last. */
export function appOrder(apps: CmApp[], postingPlan: string): string[] {
  const plan = postingPlan.toLowerCase();
  const rank = (app: CmApp, index: number) => {
    const names = [app.short, app.name.split(":")[0], app.id].map((name) => name.toLowerCase()).filter(Boolean);
    const hits = names.map((name) => plan.indexOf(name)).filter((position) => position >= 0);
    return hits.length > 0 ? Math.min(...hits) : 1_000_000 + index;
  };
  return apps.map((app, index) => ({ id: app.id, rank: rank(app, index) })).sort((a, b) => a.rank - b.rank).map((entry) => entry.id);
}

/** Pure: turn the raw feed into a 30 day plan starting on startDate (YYYY-MM-DD). */
export function buildPlan(feed: unknown, startDate: string): CmPlan {
  const root = rec(feed);
  const apps: CmApp[] = arr(root.apps).map((value) => {
    const app = rec(value);
    return { id: str(app.id), name: str(app.name, str(app.id)), short: str(app.short, str(app.name, str(app.id))), appStoreUrl: str(app.app_store_url) || null };
  }).filter((app) => app.id);
  const appById = new Map(apps.map((app) => [app.id, app]));
  const scheduler = rec(root.scheduler);
  const channelNotes = new Map(arr(root.channels).map((value) => [str(rec(value).platform), str(rec(value).note)]));
  const maxPerCommunity = Math.max(1, Number(scheduler.max_posts_per_day_per_community) || 1);
  const postingPlan = str(root.posting_plan);

  const items: CmItem[] = arr(root.drafts).map((value, index) => {
    const raw = rec(value);
    const platform = str(raw.platform, "Other");
    const appId = str(raw.app_id);
    const app = appById.get(appId);
    return {
      id: str(raw.id, "draft-" + index),
      appId,
      appName: app?.short ?? (appId || "—"),
      platform,
      group: platformGroup(platform),
      kind: str(raw.kind),
      title: str(raw.title, "Untitled"),
      body: str(raw.body),
      firstComment: str(raw.first_comment),
      destinationUrl: /^https?:\/\//i.test(str(raw.destination_url)) ? str(raw.destination_url) : null,
      status: str(raw.status, "Draft"),
      readiness: str(raw.channel_readiness),
      notes: str(raw.notes),
      date: feedDate(raw),
      dateSource: "feed" as const,
      holdReason: null,
    };
  });

  const order = appOrder(apps, postingPlan);
  const appStart = new Map(order.map((id, index) => [id, index]));
  const endDate = addDays(startDate, CALENDAR_DAYS - 1);
  const perDay = new Map<string, number>();
  const perDayPlatform = new Map<string, number>();
  const bump = (date: string, platform: string) => {
    perDay.set(date, (perDay.get(date) ?? 0) + 1);
    perDayPlatform.set(date + "|" + platform, (perDayPlatform.get(date + "|" + platform) ?? 0) + 1);
  };
  for (const item of items) if (item.date) bump(item.date, item.platform);

  const undated = items
    .filter((item) => !item.date)
    .sort((a, b) => (appStart.get(a.appId) ?? 99) - (appStart.get(b.appId) ?? 99) || primaryRank(a.platform, a.group) - primaryRank(b.platform, b.group));
  for (const item of undated) {
    if (item.group === "Product Hunt") {
      item.dateSource = "hold";
      item.holdReason = channelNotes.get(item.platform) || "Held until the feed gives it a date.";
      continue;
    }
    // Staggered one app per day, as in the plan; non-primary posts (AlternativeTo etc.) follow the day after the app's first post.
    const offset = (appStart.get(item.appId) ?? order.length) + (item.group === "AlternativeTo" ? 1 : 0);
    let date = addDays(startDate, offset);
    for (let guard = 0; guard < 120; guard += 1) {
      const platformCount = perDayPlatform.get(date + "|" + item.platform) ?? 0;
      if (platformCount < maxPerCommunity && (perDay.get(date) ?? 0) < MAX_PER_DAY) break;
      date = addDays(date, 1);
    }
    item.date = date;
    item.dateSource = "projected";
    bump(date, item.platform);
  }

  const days: CmDay[] = [];
  for (let i = 0; i < CALENDAR_DAYS; i += 1) {
    const date = addDays(startDate, i);
    days.push({ date, weekday: weekday(date), items: items.filter((item) => item.date === date).sort((a, b) => primaryRank(a.platform, a.group) - primaryRank(b.platform, b.group) || a.appName.localeCompare(b.appName)) });
  }
  const unscheduled = items.filter((item) => !item.date || item.date < startDate || item.date > endDate);
  return {
    title: str(root.title, "Content Marketing"),
    startDate,
    endDate,
    days,
    unscheduled,
    totalDrafts: items.length,
    scheduledInWindow: days.reduce((total, day) => total + day.items.length, 0),
    scheduler: {
      paused: scheduler.paused !== false,
      reason: str(scheduler.paused_reason),
      maxPerDayPerCommunity: maxPerCommunity,
      activeHours: str(scheduler.active_hours_local),
      dispatch: str(scheduler.dispatch),
    },
    postingPlan,
    caveats: str(root.general_caveats),
    feedSyncedAt: str(root.last_synced_at) || null,
    apps: apps.filter((app) => app.id !== "portfolio"),
    platforms: [...new Set(items.map((item) => item.platform))],
  };
}

let cache: { at: number; feed: unknown } | null = null;

async function fetchFeed(): Promise<unknown> {
  const response = await fetch(FEED_URL + "?t=" + Date.now(), { method: "GET", cache: "no-store", signal: AbortSignal.timeout(10_000), headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("The Content Marketing feed answered HTTP " + response.status + ".");
  const json: unknown = await response.json();
  if (!json || typeof json !== "object" || !Array.isArray((json as Json).drafts)) throw new Error("The Content Marketing feed has no drafts list.");
  return json;
}

/** Cached (5 min) read-only fetch of the feed. refresh=true bypasses the cache; on failure the last good copy is served as stale. */
export async function getContentMarketingSchedule(options: { refresh?: boolean; now?: Date } = {}): Promise<CmResult> {
  const now = options.now ?? new Date();
  let warning: string | null = null;
  let stale = false;
  if (!cache || options.refresh || now.getTime() - cache.at > CACHE_MS) {
    try {
      cache = { at: now.getTime(), feed: await fetchFeed() };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not reach the Content Marketing feed.";
      if (!cache) return { ok: false, error: message, fetchedAt: now.toISOString(), sourceUrl: PAGE_URL };
      stale = true;
      warning = message + " Showing the last copy from " + new Date(cache.at).toISOString() + ".";
    }
  }
  if (!cache) return { ok: false, error: "No data.", fetchedAt: now.toISOString(), sourceUrl: PAGE_URL };
  return { ok: true, plan: buildPlan(cache.feed, dhakaDate(now)), fetchedAt: new Date(cache.at).toISOString(), stale, warning, sourceUrl: PAGE_URL };
}
