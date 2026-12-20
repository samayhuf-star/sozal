/**
 * Content Marketing schedule: the next 30 days of automated Q&A / forum answers, read server-side from the shared feed
 * https://home.esamay.live/content-marketing-schedule/schedule.json (schema_version 1.x). Read-only: nothing is written there.
 * Items come only from the feed ("never fabricated"): days with no discovered questions show their planned capacity instead.
 */
import { arr, fetchSharedFeed, num, rec, str } from "@/lib/shared-feed";

export const FEED_URL = "https://home.esamay.live/content-marketing-schedule/schedule.json";
export const PAGE_URL = "https://home.esamay.live/content-marketing/";

export interface CmItem {
  id: string;
  platform: string;
  questionTitle: string;
  threadUrl: string | null;
  targetApp: string;
  ruleCheck: string;
  includeLink: boolean;
  scheduledAt: string | null;
  status: string;
}

export interface CmDay {
  date: string;
  weekday: number;
  dailyCount: number;
  plannedMin: number | null;
  plannedMax: number | null;
  queueStatus: string;
  items: CmItem[];
}

export interface CmPlan {
  globalStatus: string;
  pausedReason: string;
  platforms: string[];
  apps: Array<{ name: string; appStoreUrl: string | null }>;
  policy: { noLinksInBody: boolean; ruleCheckFirst: boolean; answersPerDay: string; approvalRequired: boolean };
  days: CmDay[];
  startDate: string;
  endDate: string;
  generatedAt: string | null;
  totalQueued: number;
  byPlatform: Array<{ platform: string; count: number }>;
}

export type CmResult =
  | { ok: true; plan: CmPlan; fetchedAt: string; stale: boolean; warning: string | null; feedUrl: string; sourceUrl: string }
  | { ok: false; error: string; fetchedAt: string; feedUrl: string; sourceUrl: string };

function weekday(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Pure: shape the raw feed into a plan. Never throws on odd input. */
export function buildPlan(feed: unknown): CmPlan {
  const root = rec(feed);
  const policy = rec(root.policy);
  const declared = arr(root.platforms).map((value) => str(value)).filter(Boolean);
  const days: CmDay[] = arr(root.days).map((value, dayIndex) => {
    const day = rec(value);
    const date = str(day.date);
    const items: CmItem[] = arr(day.items).map((raw, index) => {
      const item = rec(raw);
      const url = str(item.thread_url);
      return {
        id: date + "-" + dayIndex + "-" + index,
        platform: str(item.platform, "Other"),
        questionTitle: str(item.question_title, "Untitled question"),
        threadUrl: /^https?:\/\//i.test(url) ? url : null,
        targetApp: str(item.target_app),
        ruleCheck: str(item.rule_check_status, "Pending"),
        includeLink: item.include_link === true,
        scheduledAt: str(item.scheduled_time_bdt) || null,
        status: str(item.status, "Paused until approved"),
      };
    }).sort((a, b) => (a.scheduledAt ?? "").localeCompare(b.scheduledAt ?? ""));
    const capacity = rec(day.planned_capacity);
    return {
      date,
      weekday: /^\d{4}-\d{2}-\d{2}$/.test(date) ? weekday(date) : 0,
      dailyCount: Math.max(num(day.daily_count) ?? 0, items.length),
      plannedMin: num(capacity.min),
      plannedMax: num(capacity.max),
      queueStatus: str(day.queue_status),
      items,
    };
  }).filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day.date)).sort((a, b) => a.date.localeCompare(b.date));

  const platforms = [...new Set([...declared, ...days.flatMap((day) => day.items.map((item) => item.platform))])];
  return {
    globalStatus: str(root.global_status, "Unknown"),
    pausedReason: str(root.paused_reason),
    platforms,
    apps: arr(root.apps).map((value) => ({ name: str(rec(value).name), appStoreUrl: str(rec(value).app_store_url) || null })).filter((app) => app.name),
    policy: {
      noLinksInBody: policy.no_links_in_body_by_default !== false,
      ruleCheckFirst: policy.rule_check_first !== false,
      answersPerDay: str(policy.answers_per_day),
      approvalRequired: policy.approval_required !== false,
    },
    days,
    startDate: days[0]?.date ?? "",
    endDate: days[days.length - 1]?.date ?? "",
    generatedAt: str(root.generated_at_utc) || null,
    totalQueued: days.reduce((total, day) => total + day.dailyCount, 0),
    byPlatform: platforms.map((platform) => ({ platform, count: days.reduce((total, day) => total + day.items.filter((item) => item.platform === platform).length, 0) })),
  };
}

export async function getContentMarketingSchedule(options: { refresh?: boolean } = {}): Promise<CmResult> {
  const fetched = await fetchSharedFeed(FEED_URL, options);
  if (!fetched.ok) return { ok: false, error: fetched.error, fetchedAt: fetched.fetchedAt, feedUrl: FEED_URL, sourceUrl: PAGE_URL };
  return { ok: true, plan: buildPlan(fetched.json), fetchedAt: fetched.fetchedAt, stale: fetched.stale, warning: fetched.warning, feedUrl: FEED_URL, sourceUrl: PAGE_URL };
}
