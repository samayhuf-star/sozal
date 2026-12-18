import "server-only";

import { addNumber, collectPosts, emptyNumbers, latestReadings, postsInRange, postsOf, scopeAccounts, type AnalyticsPost, type Numbers } from "@/lib/analytics";
import { prisma } from "@/lib/db";
import type { DateRange } from "@/lib/date-range";
import { platformById } from "@/lib/platforms";
import { FOLLOWER_GAPS } from "@/lib/stats/followers";
import { broaderRangeHint, emptyPeriodLabel, mergeHistory, postHistoryByAccount, NO_HISTORY } from "@/lib/stats/period-label";
import { resolveDateRange } from "@/lib/date-range";
import { viewsLabelKind, VIEWS_LABEL_TEXT, type ViewsLabelKind } from "@/lib/views-label";
import { METRIC_GAP_REASON, METRICS, type Metric, type StoredPost } from "@/lib/stats/notes";

const DAY = 86_400_000;
/** Up to this many days, numbers are always "posts made in this window" (daily readings can't show day-by-day gains for a short window). */
const SHORT_RANGE_DAYS = 14;
/** A reading counts as the window's baseline when it was taken at most this long before the window starts. */
const BASELINE_SLACK_MS = 1.5 * DAY;

export type CellStatus = {
  text: string;
  tone: "muted" | "error" | "warn";
  href?: string;
  /** Short explanation shown in a tooltip / under the cell on mobile. */
  note?: string;
};

export type Cell = { value: number | null; status?: CellStatus; note?: string };

export type AccountStatsRow = {
  accountId: string;
  workspaceId: string;
  brand: string;
  platform: string;
  network: string;
  username: string;
  displayName: string;
  connected: boolean;
  healthDetail: string | null;
  healthCheckedAt: Date | null;
  capturedAt: Date | null;
  /** Error from the last reading attempt, if it failed. */
  readError: string | null;
  followers: Cell;
  followersChange: number | null;
  /** "gained": growth between a reading at the window start and one at its end. "new-posts": lifetime numbers of posts made in the window. */
  basis: "gained" | "new-posts" | "none";
  numbers: Numbers;
  metrics: Record<Metric, Cell>;
  /** When all four metric cells say the same thing, the UI shows one merged cell. */
  mergedStatus: CellStatus | null;
  postsInWindow: number;
  postsRead: number;
  /** Why views are missing, when they are: distinct from "the platform doesn't share them". */
  viewsLabel: { kind: ViewsLabelKind; text: string } | null;
  /** Text for "0 posts in this window": names the window and the last post date (see period-label.ts). */
  emptyLabel: string;
  trend: (number | null)[];
};

export type TopPost = AnalyticsPost & { value: number; basis: "gained" | "new-posts" };

function handle(username: string) {
  return username.startsWith("@") ? username : `@${username}`;
}

function sameStatus(a?: CellStatus, b?: CellStatus) {
  return Boolean(a && b && a.text === b.text && a.href === b.href);
}

export async function statsReport(input: { workspaceIds: string[]; brands: Map<string, string>; range: DateRange; youtubeKey: boolean }) {
  const { range } = input;
  const accounts = await scopeAccounts(input.workspaceIds);
  const ids = accounts.map((account) => account.id);
  const latest = await latestReadings(ids);
  const collected = await collectPosts(accounts, latest.ok);
  const windowPosts = postsInRange(collected, range);
  const histories = postHistoryByAccount(collected);
  const emptyLabelFor = (history: Parameters<typeof emptyPeriodLabel>[0]["history"]) => emptyPeriodLabel({ from: range.from, to: range.to, start: range.start, timeZone: range.timeZone, history });

  // Light list of readings (no per-post JSON) for trends and finding the window's baseline/end readings.
  const lightSince = new Date(Math.min(range.start.getTime() - 2 * DAY, Date.now() - 120 * DAY));
  const light = await prisma.accountStatSnapshot.findMany({
    where: { socialAccountId: { in: ids }, status: { not: "error" }, capturedAt: { gte: lightSince } },
    orderBy: { capturedAt: "asc" },
    select: { id: true, socialAccountId: true, capturedAt: true, views: true, followers: true },
  });

  const pairs = new Map<string, { baseline: (typeof light)[number]; end: (typeof light)[number] }>();
  if (range.days > SHORT_RANGE_DAYS) {
    for (const id of ids) {
      const mine = light.filter((row) => row.socialAccountId === id);
      const baseline = [...mine].reverse().find((row) => row.capturedAt <= range.start && row.capturedAt.getTime() >= range.start.getTime() - BASELINE_SLACK_MS);
      const end = [...mine].reverse().find((row) => row.capturedAt < range.end);
      if (baseline && end && end.capturedAt.getTime() - baseline.capturedAt.getTime() > DAY / 2) pairs.set(id, { baseline, end });
    }
  }
  const pairIds = [...pairs.values()].flatMap((pair) => [pair.baseline.id, pair.end.id]);
  const pairPosts = new Map(
    (pairIds.length ? await prisma.accountStatSnapshot.findMany({ where: { id: { in: pairIds } }, select: { id: true, posts: true } }) : []).map((row) => [row.id, postsOf(row.posts)]),
  );

  const rows: AccountStatsRow[] = [];
  const top: TopPost[] = [];
  for (const account of accounts) {
    const network = platformById(account.platform)?.label ?? account.platform;
    const reading = latest.ok.get(account.id) ?? null;
    const lastAny = latest.any.get(account.id) ?? null;
    const connected = (account.health === "HEALTHY" || account.health === "EXPIRING") && !account.disconnectedAt;
    const mine = windowPosts.filter((post) => post.accountId === account.id);
    const row: AccountStatsRow = {
      accountId: account.id,
      workspaceId: account.workspaceId,
      brand: input.brands.get(account.workspaceId) ?? "",
      platform: account.platform,
      network,
      username: account.username,
      displayName: account.displayName,
      connected,
      healthDetail: account.healthDetail,
      healthCheckedAt: account.healthCheckedAt,
      capturedAt: lastAny?.capturedAt ?? null,
      readError: lastAny?.status === "error" ? (lastAny.note ?? "unknown error") : null,
      followers: { value: reading?.followers ?? null },
      followersChange: null,
      basis: "none",
      numbers: emptyNumbers(),
      metrics: { views: { value: null }, likes: { value: null }, comments: { value: null }, shares: { value: null } },
      mergedStatus: null,
      postsInWindow: mine.length,
      postsRead: reading?.postsRead ?? 0,
      viewsLabel: null,
      emptyLabel: emptyLabelFor(histories.get(account.id) ?? NO_HISTORY),
      trend: light.filter((item) => item.socialAccountId === account.id).slice(-12).map((item) => item.views),
    };

    const pair = pairs.get(account.id);
    if (pair) {
      row.basis = "gained";
      if (pair.end.followers !== null && pair.baseline.followers !== null) row.followersChange = pair.end.followers - pair.baseline.followers;
      const before = new Map((pairPosts.get(pair.baseline.id) ?? []).map((post) => [post.id, post]));
      for (const post of pairPosts.get(pair.end.id) ?? []) {
        const old = before.get(post.id);
        // A post missing from the baseline counts only if it was made after the baseline reading.
        if (!old && !(post.postedAt && Date.parse(post.postedAt) >= pair.baseline.capturedAt.getTime())) continue;
        let gainedViews = 0;
        for (const key of METRICS) {
          const now = post[key];
          if (now === null || now === undefined) continue;
          const gain = Math.max(0, now - (old?.[key] ?? 0));
          addNumber(row.numbers, key, gain);
          if (key === "views") gainedViews = gain;
        }
        if (gainedViews > 0) top.push({ ...asTop(post, account), value: gainedViews, basis: "gained" });
      }
    } else if (reading || mine.length) {
      row.basis = "new-posts";
      for (const post of mine) {
        for (const key of METRICS) addNumber(row.numbers, key, post[key]);
        if (post.views) top.push({ ...post, value: post.views, basis: "new-posts" });
      }
    }

    row.viewsLabel = row.connected ? viewsLabelFor(row, Boolean(reading)) : null;
    fillCells(row, { hasReading: Boolean(reading), followerNote: reading?.note ?? null, youtubeKey: input.youtubeKey, posts: mine });
    rows.push(row);
  }

  const totals = emptyNumbers();
  for (const row of rows) for (const key of METRICS) addNumber(totals, key, row.numbers[key]);
  const followers = rows.reduce<number | null>((sum, row) => (row.followers.value === null ? sum : (sum ?? 0) + row.followers.value), null);
  const lastReading = rows.reduce<Date | null>((last, row) => (row.capturedAt && (!last || row.capturedAt > last) ? row.capturedAt : last), null);
  const gainedCount = rows.filter((row) => row.basis === "gained").length;
  top.sort((a, b) => b.value - a.value);
  const wholeHistory = mergeHistory(rows.map((row) => histories.get(row.accountId) ?? NO_HISTORY));
  const wider = (["30d", "90d"] as const).map((key) => ({ ...resolveDateRange({ range: key }, range.timeZone), key }));
  return {
    emptyLabel: emptyLabelFor(wholeHistory),
    broaderRange: windowPosts.length === 0 ? broaderRangeHint({ currentKey: range.key, currentDays: range.days, ranges: wider, postDates: collected.map((post) => post.postedAt) }) : null,
    rows,
    totals,
    totalsLabelKinds: rows.filter((row) => row.connected && row.viewsLabel).map((row) => row.viewsLabel!.kind),
    followers,
    lastReading,
    topPosts: top.slice(0, 5),
    basis: gainedCount === 0 ? ("new-posts" as const) : gainedCount === rows.filter((row) => row.basis !== "none").length ? ("gained" as const) : ("mixed" as const),
    postsInWindow: windowPosts.length,
    disconnected: rows.filter((row) => !row.connected).length,
  };
}

function viewsLabelFor(row: AccountStatsRow, hasReading: boolean) {
  const kind = viewsLabelKind({
    views: row.numbers.views,
    hasReading,
    readFailed: row.readError !== null,
    postsInWindow: row.postsInWindow,
    gainedBasis: row.basis === "gained",
  });
  return kind === "value" ? null : { kind, text: kind === "no_posts" ? row.emptyLabel : VIEWS_LABEL_TEXT[kind] };
}

function asTop(post: StoredPost, account: { id: string; workspaceId: string; platform: string; username: string }): AnalyticsPost {
  return {
    key: `g:${account.id}:${post.id}`,
    source: "external",
    postId: null,
    accountId: account.id,
    workspaceId: account.workspaceId,
    platform: account.platform,
    username: account.username,
    caption: post.caption,
    url: post.url,
    postedAt: post.postedAt ? new Date(post.postedAt) : null,
    views: post.views,
    likes: post.likes,
    comments: post.comments,
    shares: post.shares,
  };
}

/** Replace every would-be dash with a status computed from what we actually know. */
function fillCells(row: AccountStatsRow, context: { hasReading: boolean; followerNote: string | null; youtubeKey: boolean; posts: AnalyticsPost[] }) {
  const network = row.network;
  if (!row.connected) {
    row.mergedStatus = { text: "Not connected — Reconnect", tone: "error", href: "/dashboard/accounts", note: row.healthDetail ?? undefined };
    if (row.followers.value === null) row.followers.status = { text: "Not connected", tone: "error", href: "/dashboard/accounts" };
    return;
  }

  // Followers
  if (row.followers.value === null) {
    if (row.platform === "YOUTUBE" && !context.youtubeKey) {
      row.followers.status = { text: "Add a free YouTube Data API key", tone: "warn", href: "/admin/integrations", note: "Subscribers come from Google's free YouTube Data API v3." };
    } else if (!context.hasReading) {
      row.followers.status = { text: "Not read yet", tone: "muted", note: "Press Refresh now to read this account." };
    } else if (row.platform === "YOUTUBE") {
      row.followers.status = { text: "Connected · YouTube didn't return subscribers", tone: "muted", note: context.followerNote ?? undefined };
    } else if (FOLLOWER_GAPS[row.platform]) {
      row.followers.status = { text: `Connected · ${network} doesn't share this`, tone: "muted", note: FOLLOWER_GAPS[row.platform] };
    } else {
      row.followers.status = { text: "Not available", tone: "muted", note: context.followerNote ?? undefined };
    }
  }

  // Post numbers
  if (!context.hasReading && context.posts.length === 0) {
    row.mergedStatus = row.readError
      ? { text: VIEWS_LABEL_TEXT.sync_failed, tone: "error", note: row.readError }
      : { text: VIEWS_LABEL_TEXT.not_synced, tone: "muted", note: "Press Refresh now to read this account." };
    return;
  }
  if (row.basis !== "gained" && row.postsInWindow === 0) {
    row.mergedStatus =
      row.platform === "PINTEREST" && row.postsRead === 0
        ? { text: row.emptyLabel, tone: "muted", note: METRIC_GAP_REASON.PINTEREST }
        : { text: row.emptyLabel, tone: "muted" };
    return;
  }
  for (const key of METRICS) {
    const value = row.numbers[key];
    const cell: Cell = { value };
    if (value === null) {
      cell.status =
        row.platform === "X"
          ? { text: VIEWS_LABEL_TEXT.not_shared, tone: "muted", note: METRIC_GAP_REASON.X }
          : { text: VIEWS_LABEL_TEXT.not_shared, tone: "muted", note: `${network}: ${METRIC_GAP_REASON[row.platform] ?? "no numbers came back for these posts."}` };
    } else if (key === "views" && value === 0 && row.platform === "THREADS") {
      const reported = context.posts.filter((post) => post.views === 0).length;
      cell.note = `Threads reported 0 views for ${reported || row.postsInWindow} post${(reported || row.postsInWindow) === 1 ? "" : "s"}`;
    }
    row.metrics[key] = cell;
  }
  const statuses = METRICS.map((key) => row.metrics[key].status);
  if (statuses.every((status) => sameStatus(status, statuses[0]))) row.mergedStatus = statuses[0]!;
}

export { handle };
