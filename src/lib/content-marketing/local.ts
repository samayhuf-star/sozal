import "server-only";

import { prisma } from "@/lib/db";
import { getContentMarketingSchedule, type CmDay, type CmItem, type CmPlan, type CmResult } from "@/lib/content-marketing/schedule";

export const LOCAL_PREFIX = "local:";

export type MarketingItemView = CmItem & {
  date: string;
  source: "feed" | "local";
  /** True when a feed item was edited in Sozal. */
  edited: boolean;
};

type Row = Awaited<ReturnType<typeof prisma.marketingScheduleItem.findMany>>[number];

function weekday(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Day (YYYY-MM-DD, BDT) of an ISO time. */
export function bdtDate(iso: string): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() + 6 * 3_600_000).toISOString().slice(0, 10);
}

function localView(row: Row): MarketingItemView {
  const scheduledAt = row.scheduledAt;
  return {
    id: LOCAL_PREFIX + row.id,
    date: row.date ?? (scheduledAt ? bdtDate(scheduledAt) : null) ?? "",
    platform: row.platform ?? "Other",
    questionTitle: row.questionTitle ?? "Untitled question",
    threadUrl: row.threadUrl,
    targetApp: row.targetApp ?? "",
    ruleCheck: row.ruleCheck ?? "Pending",
    includeLink: row.includeLink ?? false,
    scheduledAt,
    status: row.status ?? "Draft",
    source: "local",
    edited: false,
  };
}

function applyOverride(item: CmItem, row: Row): CmItem {
  return {
    ...item,
    platform: row.platform ?? item.platform,
    questionTitle: row.questionTitle ?? item.questionTitle,
    threadUrl: row.threadUrl !== null ? (row.threadUrl === "" ? null : row.threadUrl) : item.threadUrl,
    targetApp: row.targetApp ?? item.targetApp,
    ruleCheck: row.ruleCheck ?? item.ruleCheck,
    includeLink: row.includeLink ?? item.includeLink,
    scheduledAt: row.scheduledAt ?? item.scheduledAt,
    status: row.status ?? item.status,
  };
}

function emptyPlan(): CmPlan {
  return {
    globalStatus: "Unknown",
    pausedReason: "",
    platforms: [],
    apps: [],
    policy: { noLinksInBody: true, ruleCheckFirst: true, answersPerDay: "", approvalRequired: true },
    days: [],
    startDate: "",
    endDate: "",
    generatedAt: null,
    totalQueued: 0,
    byPlatform: [],
  };
}

/** Merge local Sozal items and overrides into a feed plan. Pure. */
export function mergePlan(plan: CmPlan, rows: Row[]): CmPlan {
  const overrides = new Map(rows.filter((r) => r.kind === "override" && r.feedItemId).map((r) => [r.feedItemId as string, r]));
  const days = new Map<string, CmDay>();
  const origin = new Map<string, string>(); // item id -> original day
  for (const day of plan.days) {
    days.set(day.date, { ...day, items: [] });
    for (const item of day.items) {
      const row = overrides.get(item.id);
      if (row?.hidden) continue;
      const merged = row ? applyOverride(item, row) : item;
      const date = row?.date ?? day.date;
      if (!days.has(date)) days.set(date, { date, weekday: weekday(date), dailyCount: 0, plannedMin: null, plannedMax: null, queueStatus: "", items: [] });
      days.get(date)!.items.push(merged);
      origin.set(item.id, day.date);
    }
  }
  for (const row of rows.filter((r) => r.kind === "local" && !r.hidden)) {
    const view = localView(row);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(view.date)) continue;
    if (!days.has(view.date)) days.set(view.date, { date: view.date, weekday: weekday(view.date), dailyCount: 0, plannedMin: null, plannedMax: null, queueStatus: "", items: [] });
    days.get(view.date)!.items.push(view);
  }
  const sorted = [...days.values()].sort((a, b) => a.date.localeCompare(b.date)).map((day) => ({
    ...day,
    items: [...day.items].sort((a, b) => (a.scheduledAt ?? "").localeCompare(b.scheduledAt ?? "")),
    dailyCount: Math.max(plan.days.find((d) => d.date === day.date)?.dailyCount ?? 0, day.items.length),
  }));
  const platforms = [...new Set([...plan.platforms, ...sorted.flatMap((day) => day.items.map((item) => item.platform))])];
  return {
    ...plan,
    platforms,
    days: sorted,
    startDate: sorted[0]?.date ?? "",
    endDate: sorted[sorted.length - 1]?.date ?? "",
    totalQueued: sorted.reduce((total, day) => total + day.dailyCount, 0),
    byPlatform: platforms.map((platform) => ({ platform, count: sorted.reduce((total, day) => total + day.items.filter((item) => item.platform === platform).length, 0) })),
  };
}

async function loadRows(): Promise<Row[]> {
  return prisma.marketingScheduleItem.findMany();
}

/** The Content Marketing Schedule as Sozal shows it: the shared feed plus local Sozal items and edits. */
export async function getMergedMarketingSchedule(options: { refresh?: boolean } = {}): Promise<CmResult & { localChanges?: number }> {
  const [feed, rows] = await Promise.all([getContentMarketingSchedule(options), loadRows().catch(() => [] as Row[])]);
  if (!feed.ok) {
    if (rows.length === 0) return feed;
    return { ok: true, plan: mergePlan(emptyPlan(), rows), fetchedAt: feed.fetchedAt, stale: true, warning: "The shared feed could not be read: " + feed.error, feedUrl: feed.feedUrl, sourceUrl: feed.sourceUrl, localChanges: rows.length };
  }
  return { ...feed, plan: mergePlan(feed.plan, rows), localChanges: rows.length };
}

/** Flat list of visible items with their day and source. */
export async function listMarketingItems(): Promise<{ result: Awaited<ReturnType<typeof getMergedMarketingSchedule>>; items: MarketingItemView[] }> {
  const [result, rows] = await Promise.all([getMergedMarketingSchedule(), loadRows().catch(() => [] as Row[])]);
  const overrides = new Set(rows.filter((r) => r.kind === "override").map((r) => r.feedItemId));
  const items: MarketingItemView[] = [];
  if (result.ok) {
    for (const day of result.plan.days) {
      for (const item of day.items) {
        const local = item.id.startsWith(LOCAL_PREFIX);
        items.push({ ...item, date: day.date, source: local ? "local" : "feed", edited: !local && overrides.has(item.id) });
      }
    }
  }
  return { result, items };
}

export type MarketingInput = {
  date?: string;
  scheduledAt?: string | null;
  platform?: string;
  questionTitle?: string;
  threadUrl?: string | null;
  targetApp?: string;
  ruleCheck?: string;
  includeLink?: boolean;
  status?: string;
};

type Fail = { ok: false; status: number; error: string };

export function parseMarketingInput(body: Record<string, unknown>): { ok: true; data: MarketingInput } | Fail {
  const data: MarketingInput = {};
  const text = (k: keyof MarketingInput, max: number) => {
    if (!(k in body) || body[k] === undefined) return null;
    if (typeof body[k] !== "string") return k + " must be text.";
    if ((body[k] as string).length > max) return k + " is too long.";
    return null;
  };
  for (const [k, max] of [["platform", 60], ["questionTitle", 500], ["targetApp", 120], ["ruleCheck", 120], ["status", 120]] as const) {
    const err = text(k, max);
    if (err) return { ok: false, status: 400, error: err };
    if (typeof body[k] === "string") (data as Record<string, unknown>)[k] = (body[k] as string).trim();
  }
  if ("threadUrl" in body) {
    if (body.threadUrl === null || body.threadUrl === "") data.threadUrl = null;
    else if (typeof body.threadUrl === "string" && /^https?:\/\//i.test(body.threadUrl) && body.threadUrl.length <= 2000) data.threadUrl = body.threadUrl;
    else return { ok: false, status: 400, error: "threadUrl must be an http(s) URL or null." };
  }
  if ("includeLink" in body) {
    if (typeof body.includeLink !== "boolean") return { ok: false, status: 400, error: "includeLink must be true or false." };
    data.includeLink = body.includeLink;
  }
  if ("scheduledAt" in body) {
    if (body.scheduledAt === null || body.scheduledAt === "") data.scheduledAt = null;
    else if (typeof body.scheduledAt === "string" && !Number.isNaN(new Date(body.scheduledAt).getTime())) data.scheduledAt = new Date(body.scheduledAt).toISOString();
    else return { ok: false, status: 400, error: "scheduledAt must be an ISO date-time." };
  }
  if ("date" in body) {
    if (typeof body.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.date)) return { ok: false, status: 400, error: "date must be YYYY-MM-DD." };
    data.date = body.date;
  }
  return { ok: true, data };
}

export async function createMarketingItem(input: MarketingInput, userId: string | null) {
  if (!input.questionTitle) return { ok: false as const, status: 400, error: "questionTitle is required." };
  const date = input.date ?? (input.scheduledAt ? bdtDate(input.scheduledAt) : null);
  if (!date) return { ok: false as const, status: 400, error: "Give a date (YYYY-MM-DD) or a scheduledAt time." };
  const row = await prisma.marketingScheduleItem.create({
    data: {
      kind: "local",
      date,
      platform: input.platform ?? null,
      questionTitle: input.questionTitle,
      threadUrl: input.threadUrl ?? null,
      targetApp: input.targetApp ?? null,
      ruleCheck: input.ruleCheck ?? null,
      includeLink: input.includeLink ?? null,
      scheduledAt: input.scheduledAt ?? null,
      status: input.status ?? null,
      createdById: userId,
    },
  });
  return { ok: true as const, item: localView(row) };
}

async function findFeedItem(id: string) {
  const feed = await getContentMarketingSchedule();
  if (!feed.ok) return null;
  for (const day of feed.plan.days) {
    const item = day.items.find((i) => i.id === id);
    if (item) return { item, date: day.date };
  }
  return null;
}

export async function updateMarketingItem(id: string, input: MarketingInput, userId: string | null) {
  const patch = {
    ...(input.platform !== undefined ? { platform: input.platform } : {}),
    ...(input.questionTitle !== undefined ? { questionTitle: input.questionTitle } : {}),
    ...(input.threadUrl !== undefined ? { threadUrl: input.threadUrl ?? "" } : {}),
    ...(input.targetApp !== undefined ? { targetApp: input.targetApp } : {}),
    ...(input.ruleCheck !== undefined ? { ruleCheck: input.ruleCheck } : {}),
    ...(input.includeLink !== undefined ? { includeLink: input.includeLink } : {}),
    ...(input.scheduledAt !== undefined ? { scheduledAt: input.scheduledAt } : {}),
    ...(input.status !== undefined ? { status: input.status } : {}),
    ...(input.date !== undefined ? { date: input.date } : input.scheduledAt ? { date: bdtDate(input.scheduledAt) ?? undefined } : {}),
  };
  if (id.startsWith(LOCAL_PREFIX)) {
    const row = await prisma.marketingScheduleItem.findFirst({ where: { id: id.slice(LOCAL_PREFIX.length), kind: "local", hidden: false } });
    if (!row) return { ok: false as const, status: 404, error: "Schedule item not found." };
    const updated = await prisma.marketingScheduleItem.update({ where: { id: row.id }, data: patch });
    return { ok: true as const, item: localView(updated) };
  }
  const found = await findFeedItem(id);
  if (!found) return { ok: false as const, status: 404, error: "Schedule item not found." };
  const existing = await prisma.marketingScheduleItem.findUnique({ where: { feedItemId: id } });
  if (existing?.hidden) return { ok: false as const, status: 404, error: "Schedule item not found." };
  await prisma.marketingScheduleItem.upsert({
    where: { feedItemId: id },
    create: { kind: "override", feedItemId: id, createdById: userId, ...patch },
    update: patch,
  });
  const { items } = await listMarketingItems();
  return { ok: true as const, item: items.find((i) => i.id === id) ?? null };
}

export async function deleteMarketingItem(id: string, userId: string | null) {
  if (id.startsWith(LOCAL_PREFIX)) {
    const row = await prisma.marketingScheduleItem.findFirst({ where: { id: id.slice(LOCAL_PREFIX.length), kind: "local" } });
    if (!row) return { ok: false as const, status: 404, error: "Schedule item not found." };
    await prisma.marketingScheduleItem.delete({ where: { id: row.id } });
    return { ok: true as const, id, deleted: "local" as const };
  }
  const found = await findFeedItem(id);
  if (!found) return { ok: false as const, status: 404, error: "Schedule item not found." };
  // Feed items live on home.esamay.live, which Sozal never writes to: hide them in Sozal instead.
  await prisma.marketingScheduleItem.upsert({
    where: { feedItemId: id },
    create: { kind: "override", feedItemId: id, hidden: true, createdById: userId },
    update: { hidden: true },
  });
  return { ok: true as const, id, deleted: "hidden" as const };
}
