import "server-only";

import type { Prisma, SocialPlatform } from "@prisma/client";

import { prisma } from "@/lib/db";
import { PLATFORMS } from "@/lib/platforms";

export const RANGES = [7, 30, 90] as const;

export type AnalyticsFilters = {
  days: number;
  platform?: SocialPlatform;
  workspaceId?: string;
};

type Totals = { views: number; likes: number; comments: number; shares: number };

const DAY = 24 * 60 * 60 * 1000;

function dayKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

function startOfDayUtc(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function emptyTotals(): Totals {
  return { views: 0, likes: 0, comments: 0, shares: 0 };
}

function engagement(totals: Totals) {
  const interactions = totals.likes + totals.comments + totals.shares;
  return totals.views > 0 ? interactions / totals.views : null;
}

export function parseFilters(params: { days?: string; platform?: string; workspace?: string }): AnalyticsFilters {
  const days = Number(params.days);
  const platform = PLATFORMS.find((item) => item.id === params.platform)?.id as SocialPlatform | undefined;
  return {
    days: (RANGES as readonly number[]).includes(days) ? days : 30,
    platform,
    workspaceId: params.workspace || undefined,
  };
}

export async function getAdminAnalytics(filters: AnalyticsFilters) {
  const today = startOfDayUtc(new Date());
  const from = new Date(today.getTime() - (filters.days - 1) * DAY);
  const days: string[] = [];
  for (let i = 0; i < filters.days; i += 1) days.push(dayKey(new Date(from.getTime() + i * DAY)));

  const accountWhere: Prisma.SocialAccountWhereInput = {
    ...(filters.platform ? { platform: filters.platform } : {}),
    ...(filters.workspaceId ? { workspaceId: filters.workspaceId } : {}),
  };
  const targetWhere: Prisma.PostTargetWhereInput = {
    status: "PUBLISHED",
    post: {
      publishedAt: { gte: from },
      ...(filters.workspaceId ? { workspaceId: filters.workspaceId } : {}),
    },
    ...(filters.platform ? { socialAccount: { platform: filters.platform } } : {}),
  };

  const [accounts, targets, snapshots, postStatus, userTotal, usersInRange, workspaceTotal, workspaces, subscriptions] = await Promise.all([
    prisma.socialAccount.findMany({
      where: { ...accountWhere, disconnectedAt: null },
      include: { workspace: { select: { id: true, name: true } } },
    }),
    prisma.postTarget.findMany({
      where: targetWhere,
      include: {
        post: { select: { id: true, caption: true, title: true, publishedAt: true, workspaceId: true, workspace: { select: { name: true } } } },
        socialAccount: { select: { platform: true, username: true } },
      },
    }),
    prisma.accountMetricSnapshot.findMany({
      where: { day: { gte: from }, socialAccount: accountWhere },
      orderBy: { day: "asc" },
    }),
    prisma.post.groupBy({
      by: ["status"],
      where: {
        createdAt: { gte: from },
        ...(filters.workspaceId ? { workspaceId: filters.workspaceId } : {}),
      },
      _count: true,
    }),
    prisma.user.count(),
    prisma.user.findMany({ where: { createdAt: { gte: from } }, select: { createdAt: true } }),
    prisma.workspace.count(),
    prisma.workspace.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.billingAccount.count({ where: { status: "ACTIVE" } }),
  ]);

  // --- Engagement totals, daily series, platform and brand breakdowns, top posts ---
  const totals = emptyTotals();
  const dailyEngagement = new Map<string, Totals & { posts: number }>(days.map((d) => [d, { ...emptyTotals(), posts: 0 }]));
  const byPlatform = new Map<string, Totals & { posts: number }>();
  const byBrand = new Map<string, Totals & { name: string; posts: number }>();
  let measured = 0;

  for (const target of targets) {
    const row = {
      views: target.views ?? 0,
      likes: target.likes ?? 0,
      comments: target.comments ?? 0,
      shares: target.shares ?? 0,
    };
    if (target.metricsSyncedAt) measured += 1;
    totals.views += row.views;
    totals.likes += row.likes;
    totals.comments += row.comments;
    totals.shares += row.shares;

    const published = target.post.publishedAt;
    const bucket = published ? dailyEngagement.get(dayKey(published)) : undefined;
    if (bucket) {
      bucket.views += row.views;
      bucket.likes += row.likes;
      bucket.comments += row.comments;
      bucket.shares += row.shares;
      bucket.posts += 1;
    }

    const platform = byPlatform.get(target.socialAccount.platform) ?? { ...emptyTotals(), posts: 0 };
    platform.views += row.views;
    platform.likes += row.likes;
    platform.comments += row.comments;
    platform.shares += row.shares;
    platform.posts += 1;
    byPlatform.set(target.socialAccount.platform, platform);

    const brand = byBrand.get(target.post.workspaceId) ?? { ...emptyTotals(), name: target.post.workspace.name, posts: 0 };
    brand.views += row.views;
    brand.likes += row.likes;
    brand.comments += row.comments;
    brand.shares += row.shares;
    brand.posts += 1;
    byBrand.set(target.post.workspaceId, brand);
  }

  const topPosts = targets
    .map((target) => ({
      id: target.post.id,
      caption: (target.post.title || target.post.caption || "(no caption)").slice(0, 90),
      brand: target.post.workspace.name,
      platform: target.socialAccount.platform,
      username: target.socialAccount.username,
      url: target.platformUrl,
      views: target.views,
      likes: target.likes,
      comments: target.comments,
      shares: target.shares,
      score: (target.likes ?? 0) + (target.comments ?? 0) + (target.shares ?? 0),
    }))
    .sort((a, b) => b.score - a.score || (b.views ?? 0) - (a.views ?? 0))
    .slice(0, 10);

  // --- Followers: latest value per account, change vs first snapshot in range ---
  const perAccount = new Map<string, { first: number | null; last: number | null; following: number | null }>();
  for (const snap of snapshots) {
    const entry = perAccount.get(snap.socialAccountId) ?? { first: null, last: null, following: null };
    if (snap.followers !== null) {
      if (entry.first === null) entry.first = snap.followers;
      entry.last = snap.followers;
    }
    if (snap.following !== null) entry.following = snap.following;
    perAccount.set(snap.socialAccountId, entry);
  }

  // Daily follower series: carry each account's last known value forward.
  const snapshotsByDay = new Map<string, Map<string, number>>();
  for (const snap of snapshots) {
    if (snap.followers === null) continue;
    const key = dayKey(snap.day);
    const map = snapshotsByDay.get(key) ?? new Map<string, number>();
    map.set(snap.socialAccountId, snap.followers);
    snapshotsByDay.set(key, map);
  }
  const carried = new Map<string, number>();
  const followerSeries = days.map((day) => {
    const map = snapshotsByDay.get(day);
    if (map) for (const [id, value] of map) carried.set(id, value);
    return { day, value: carried.size > 0 ? Array.from(carried.values()).reduce((a, b) => a + b, 0) : null };
  });

  const accountRows = accounts
    .map((account) => {
      const stat = perAccount.get(account.id);
      return {
        id: account.id,
        platform: account.platform,
        username: account.username,
        displayName: account.displayName,
        brand: account.workspace.name,
        health: account.health,
        followers: stat?.last ?? null,
        change: stat && stat.first !== null && stat.last !== null ? stat.last - stat.first : null,
        following: stat?.following ?? null,
      };
    })
    .sort((a, b) => (b.followers ?? -1) - (a.followers ?? -1));

  const followersKnown = accountRows.filter((row) => row.followers !== null);
  const followersTotal = followersKnown.length ? followersKnown.reduce((sum, row) => sum + (row.followers ?? 0), 0) : null;
  const followersChange = accountRows.some((row) => row.change !== null)
    ? accountRows.reduce((sum, row) => sum + (row.change ?? 0), 0)
    : null;

  const platformFollowers = new Map<string, number>();
  const platformAccounts = new Map<string, number>();
  for (const row of accountRows) {
    platformAccounts.set(row.platform, (platformAccounts.get(row.platform) ?? 0) + 1);
    if (row.followers !== null) platformFollowers.set(row.platform, (platformFollowers.get(row.platform) ?? 0) + row.followers);
  }

  const signupsByDay = new Map<string, number>(days.map((d) => [d, 0]));
  for (const user of usersInRange) {
    const key = dayKey(user.createdAt);
    signupsByDay.set(key, (signupsByDay.get(key) ?? 0) + 1);
  }

  const status = (name: string) => postStatus.find((row) => row.status === name)?._count ?? 0;

  const platformRows = PLATFORMS.map((platform) => {
    const row = byPlatform.get(platform.id) ?? { ...emptyTotals(), posts: 0 };
    return {
      id: platform.id,
      label: platform.label,
      accounts: platformAccounts.get(platform.id) ?? 0,
      followers: platformFollowers.get(platform.id) ?? null,
      posts: row.posts,
      views: row.views,
      likes: row.likes,
      comments: row.comments,
      shares: row.shares,
      engagement: engagement(row),
    };
  }).filter((row) => row.accounts > 0 || row.posts > 0);

  return {
    filters,
    range: { from: dayKey(from), to: dayKey(today) },
    workspaces,
    kpis: {
      users: userTotal,
      newUsers: usersInRange.length,
      workspaces: workspaceTotal,
      activeSubscriptions: subscriptions,
      accounts: accounts.length,
      postsPublished: targets.length,
      postsScheduled: status("SCHEDULED"),
      postsFailed: status("FAILED") + status("PARTIAL"),
      ...totals,
      engagement: engagement(totals),
      measuredPosts: measured,
      followers: followersTotal,
      followersChange,
    },
    series: {
      days,
      posts: days.map((d) => dailyEngagement.get(d)?.posts ?? 0),
      views: days.map((d) => dailyEngagement.get(d)?.views ?? 0),
      likes: days.map((d) => dailyEngagement.get(d)?.likes ?? 0),
      comments: days.map((d) => dailyEngagement.get(d)?.comments ?? 0),
      shares: days.map((d) => dailyEngagement.get(d)?.shares ?? 0),
      signups: days.map((d) => signupsByDay.get(d) ?? 0),
      followers: followerSeries.map((point) => point.value),
    },
    platforms: platformRows,
    brands: Array.from(byBrand.entries())
      .map(([id, row]) => ({ id, ...row, engagement: engagement(row) }))
      .sort((a, b) => b.likes + b.comments + b.shares - (a.likes + a.comments + a.shares))
      .slice(0, 10),
    topPosts,
    accounts: accountRows,
  };
}

export type AdminAnalytics = Awaited<ReturnType<typeof getAdminAnalytics>>;
