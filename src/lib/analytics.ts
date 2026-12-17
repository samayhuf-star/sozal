import "server-only";

import { REMOVED_BY_YOU } from "@/lib/account-health";
import { prisma } from "@/lib/db";
import { inRange, type DateRange } from "@/lib/date-range";
import { effectiveDate } from "@/lib/post-dates";
import { postKeys } from "@/lib/post-match";
import { METRICS, type Metric, type StoredPost } from "@/lib/stats/notes";

/**
 * One post with numbers, from either source:
 * - "sozal": a PostTarget of a post made in Sozal (metrics pulled from the account feed / webhook)
 * - "external": a post in the account's latest AccountStatSnapshot that Sozal didn't make ("Posted outside Sozal")
 * Posts found in both are merged into one "sozal" row (matched by normalised URL).
 */
export type AnalyticsPost = {
  key: string;
  source: "sozal" | "external";
  postId: string | null;
  accountId: string;
  workspaceId: string;
  platform: string;
  username: string;
  caption: string;
  url: string | null;
  postedAt: Date | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
};

export type ScopeAccount = {
  id: string;
  workspaceId: string;
  platform: string;
  username: string;
  displayName: string;
  health: string;
  healthDetail: string | null;
  disconnectedAt: Date | null;
  healthCheckedAt: Date | null;
};

export function normalizeUrl(value: string | null | undefined) {
  if (!value) return null;
  return value.replace(/^https?:\/\/(www\.|m\.|mobile\.)?/i, "").replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase() || null;
}

export function postsOf(value: unknown): StoredPost[] {
  return Array.isArray(value) ? (value as StoredPost[]) : [];
}

function parseDate(value: string | null | undefined) {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time) : null;
}

/** Accounts shown on Stats / Analytics for these brands (Quora has no API; hidden pages stay hidden). */
export async function scopeAccounts(workspaceIds: string[]): Promise<ScopeAccount[]> {
  return prisma.socialAccount.findMany({
    where: {
      workspaceId: { in: workspaceIds },
      platform: { not: "QUORA" },
      OR: [{ health: { not: "DISCONNECTED" } }, { healthDetail: null }, { healthDetail: { not: REMOVED_BY_YOU } }],
    },
    orderBy: [{ platform: "asc" }, { username: "asc" }],
    select: { id: true, workspaceId: true, platform: true, username: true, displayName: true, health: true, healthDetail: true, disconnectedAt: true, healthCheckedAt: true },
  });
}

/** Latest successful reading per account (with its per-post JSON), and the latest reading of any status. */
export async function latestReadings(accountIds: string[]) {
  const [ok, any] = await Promise.all([
    prisma.accountStatSnapshot.findMany({
      where: { socialAccountId: { in: accountIds }, status: { not: "error" } },
      orderBy: { capturedAt: "desc" },
      distinct: ["socialAccountId"],
    }),
    prisma.accountStatSnapshot.findMany({
      where: { socialAccountId: { in: accountIds } },
      orderBy: { capturedAt: "desc" },
      distinct: ["socialAccountId"],
      select: { socialAccountId: true, capturedAt: true, status: true, note: true },
    }),
  ]);
  return {
    ok: new Map(ok.map((row) => [row.socialAccountId, row])),
    any: new Map(any.map((row) => [row.socialAccountId, row])),
  };
}

/** Every post with numbers for these accounts, Sozal and external merged and de-duplicated. */
export async function collectPosts(accounts: ScopeAccount[], latest: Awaited<ReturnType<typeof latestReadings>>["ok"]) {
  const accountIds = accounts.map((account) => account.id);
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const targets = accountIds.length
    ? await prisma.postTarget.findMany({
        where: {
          socialAccountId: { in: accountIds },
          OR: [{ platformUrl: { not: null } }, { views: { not: null } }, { likes: { not: null } }, { comments: { not: null } }, { shares: { not: null } }],
        },
        include: { post: { select: { id: true, title: true, caption: true, status: true, publishedAt: true, scheduledAt: true, createdAt: true, updatedAt: true } } },
        take: 5000,
      })
    : [];

  const posts: AnalyticsPost[] = [];
  const byUrl = new Map<string, AnalyticsPost>();
  for (const target of targets) {
    const account = byId.get(target.socialAccountId);
    if (!account) continue;
    const row: AnalyticsPost = {
      key: `t:${target.id}`,
      source: "sozal",
      postId: target.postId,
      accountId: account.id,
      workspaceId: account.workspaceId,
      platform: account.platform,
      username: account.username,
      caption: (target.post.title || target.captionOverride || target.post.caption || "").replace(/\s+/g, " ").slice(0, 140),
      url: target.platformUrl,
      // Published posts are dated by when they went out, never by a (possibly future) scheduledAt.
      postedAt: effectiveDate(target.post),
      views: target.views,
      likes: target.likes,
      comments: target.comments,
      shares: target.shares,
    };
    posts.push(row);
    for (const key of postKeys(target.platformUrl)) byUrl.set(`${account.id}|${key}`, row);
  }

  for (const account of accounts) {
    const reading = latest.get(account.id);
    if (!reading) continue;
    const seen = new Set<string>();
    for (const stored of postsOf(reading.posts)) {
      if (seen.has(stored.id)) continue;
      seen.add(stored.id);
      // Match by URL or numeric post id (Facebook feeds return /reel/<id> where /videos/<id> was stored).
      const match = postKeys(stored.url).map((key) => byUrl.get(`${account.id}|${key}`)).find(Boolean);
      if (match) {
        // Same post: keep the Sozal row, prefer the feed's (usually fresher) numbers where present.
        for (const key of METRICS) if (typeof stored[key] === "number") match[key] = stored[key];
        match.postedAt = parseDate(stored.postedAt) ?? match.postedAt;
        continue;
      }
      posts.push({
        key: `s:${account.id}:${stored.id}`,
        source: "external",
        postId: null,
        accountId: account.id,
        workspaceId: account.workspaceId,
        platform: account.platform,
        username: account.username,
        caption: (stored.caption ?? "").replace(/\s+/g, " ").slice(0, 140),
        url: stored.url,
        postedAt: parseDate(stored.postedAt),
        views: stored.views ?? null,
        likes: stored.likes ?? null,
        comments: stored.comments ?? null,
        shares: stored.shares ?? null,
      });
    }
  }
  return posts;
}

export type Numbers = Record<Metric, number | null>;

export const emptyNumbers = (): Numbers => ({ views: null, likes: null, comments: null, shares: null });

export function addNumber(target: Numbers, key: Metric, value: number | null | undefined) {
  if (value === null || value === undefined) return;
  target[key] = (target[key] ?? 0) + value;
}

export function postsInRange(posts: AnalyticsPost[], range: Pick<DateRange, "start" | "end">) {
  return posts.filter((post) => inRange(post.postedAt, range));
}
