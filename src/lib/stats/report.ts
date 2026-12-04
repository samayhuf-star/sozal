import "server-only";

import { prisma } from "@/lib/db";
import { METRICS, type Metric, type StoredPost } from "@/lib/stats/notes";

const DAY = 86_400_000;

type Numbers = Record<Metric, number | null>;

export type AccountStatsRow = {
  accountId: string;
  platform: string;
  username: string;
  displayName: string;
  capturedAt: Date | null;
  status: string | null;
  note: string | null;
  followers: number | null;
  followersChange: number | null;
  /** "gained": growth since a reading `days` ago. "new-posts": lifetime numbers of posts made in the window (first readings). */
  basis: "gained" | "new-posts" | "none";
  numbers: Numbers;
  newPosts: number;
  trend: { at: Date; views: number | null }[];
};

export type TopPost = StoredPost & { platform: string; username: string; value: number; basis: "gained" | "new-posts" };

const empty = (): Numbers => ({ views: null, likes: null, comments: null, shares: null });

function addTo(target: Numbers, key: Metric, value: number | null) {
  if (value === null) return;
  target[key] = (target[key] ?? 0) + value;
}

function postsOf(value: unknown): StoredPost[] {
  return Array.isArray(value) ? (value as StoredPost[]) : [];
}

export async function brandStats(workspaceId: string, days: number) {
  const accounts = await prisma.socialAccount.findMany({
    where: { workspaceId, disconnectedAt: null, platform: { not: "QUORA" } },
    orderBy: [{ platform: "asc" }, { username: "asc" }],
    select: { id: true, platform: true, username: true, displayName: true },
  });
  const since = new Date(Date.now() - Math.max(days * 2, 120) * DAY);
  const snapshots = await prisma.accountStatSnapshot.findMany({
    where: { workspaceId, capturedAt: { gte: since } },
    orderBy: { capturedAt: "asc" },
  });

  const rows: AccountStatsRow[] = [];
  const top: TopPost[] = [];
  for (const account of accounts) {
    const mine = snapshots.filter((snapshot) => snapshot.socialAccountId === account.id);
    const readings = mine.filter((snapshot) => snapshot.status !== "error");
    const latestAny = mine.at(-1) ?? null;
    const latest = readings.at(-1) ?? null;
    const row: AccountStatsRow = {
      accountId: account.id,
      platform: account.platform,
      username: account.username,
      displayName: account.displayName,
      capturedAt: latestAny?.capturedAt ?? null,
      status: latestAny?.status ?? null,
      note: latestAny?.status === "error" ? `Last reading failed: ${latestAny.note ?? "unknown error"}` : (latest?.note ?? null),
      followers: latest?.followers ?? null,
      followersChange: null,
      basis: "none",
      numbers: empty(),
      newPosts: 0,
      trend: readings.slice(-12).map((snapshot) => ({ at: snapshot.capturedAt, views: snapshot.views })),
    };
    if (latest) {
      const windowStart = latest.capturedAt.getTime() - days * DAY;
      const current = postsOf(latest.posts);
      row.newPosts = current.filter((post) => post.postedAt && Date.parse(post.postedAt) >= windowStart).length;
      const baseline = [...readings].reverse().find((snapshot) => snapshot.capturedAt.getTime() <= latest.capturedAt.getTime() - (days - 0.5) * DAY) ?? null;
      if (baseline) {
        row.basis = "gained";
        if (latest.followers !== null && baseline.followers !== null) row.followersChange = latest.followers - baseline.followers;
        const before = new Map(postsOf(baseline.posts).map((post) => [post.id, post]));
        for (const post of current) {
          const old = before.get(post.id);
          // A post missing from the older reading counts only if it is newer than that reading.
          if (!old && !(post.postedAt && Date.parse(post.postedAt) >= baseline.capturedAt.getTime())) continue;
          let gainedViews = 0;
          for (const key of METRICS) {
            const now = post[key];
            if (now === null || now === undefined) continue;
            const gain = Math.max(0, now - (old?.[key] ?? 0));
            addTo(row.numbers, key, gain);
            if (key === "views") gainedViews = gain;
          }
          if (gainedViews > 0) top.push({ ...post, platform: account.platform, username: account.username, value: gainedViews, basis: "gained" });
        }
      } else {
        row.basis = "new-posts";
        for (const post of current) {
          if (!post.postedAt || Date.parse(post.postedAt) < windowStart) continue;
          for (const key of METRICS) addTo(row.numbers, key, post[key] ?? null);
          if (post.views) top.push({ ...post, platform: account.platform, username: account.username, value: post.views, basis: "new-posts" });
        }
      }
    }
    rows.push(row);
  }

  const totals = empty();
  for (const row of rows) for (const key of METRICS) addTo(totals, key, row.numbers[key]);
  const followers = rows.reduce<number | null>((sum, row) => (row.followers === null ? sum : (sum ?? 0) + row.followers), null);
  const lastReading = rows.reduce<Date | null>((last, row) => (row.capturedAt && (!last || row.capturedAt > last) ? row.capturedAt : last), null);
  top.sort((a, b) => b.value - a.value);
  return { rows, totals, followers, lastReading, topPosts: top.slice(0, 5) };
}
