import "server-only";

import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { postForMe } from "@/lib/postforme";
import { readFollowers } from "@/lib/stats/followers";
import { METRICS, POST_METRIC_GAPS, type StoredPost } from "@/lib/stats/notes";

const MAX_STORED_POSTS = 500;

function sum(posts: StoredPost[], key: (typeof METRICS)[number]) {
  let seen = false;
  let total = 0;
  for (const post of posts) {
    const value = post[key];
    if (typeof value === "number") {
      seen = true;
      total += value;
    }
  }
  return seen ? total : null;
}

/** Take one reading of every connected account in a brand (or every brand when none is given). */
export async function syncStats(workspaceId?: string) {
  const adapter = postForMe();
  const accounts = await prisma.socialAccount.findMany({
    where: {
      disconnectedAt: null,
      postformeAccountId: { not: null },
      platform: { not: "QUORA" },
      ...(workspaceId ? { workspaceId } : {}),
    },
    select: { id: true, workspaceId: true, platform: true, username: true, postformeAccountId: true },
  });

  let ok = 0;
  let failed = 0;
  for (const account of accounts) {
    const remoteId = account.postformeAccountId!;
    try {
      const [feed, remote] = await Promise.all([
        adapter.getAccountFeed(remoteId, { maxPages: 10 }),
        account.platform === "YOUTUBE" ? adapter.getAccount(remoteId).catch(() => null) : Promise.resolve(null),
      ]);
      const followers = await readFollowers({ platform: account.platform, username: account.username, platformUserId: remote?.platformUserId });
      const posts: StoredPost[] = feed.posts.slice(0, MAX_STORED_POSTS).map((post) => ({
        id: post.id,
        url: post.url,
        caption: post.caption.slice(0, 100),
        postedAt: post.postedAt,
        ...post.metrics,
      }));
      const totals = Object.fromEntries(METRICS.map((key) => [key, sum(posts, key)])) as Record<(typeof METRICS)[number], number | null>;
      const missingMetric = METRICS.some((key) => totals[key] === null);
      const notes = [
        posts.length === 0 ? "No posts came back from the network." : null,
        !feed.complete || feed.posts.length > MAX_STORED_POSTS ? `Read the newest ${posts.length} posts only.` : null,
        missingMetric ? (POST_METRIC_GAPS[account.platform] ?? null) : null,
        followers.note,
      ].filter(Boolean);
      const status = posts.length === 0 && followers.followers === null ? "no_data" : missingMetric || followers.followers === null ? "partial" : "ok";

      await prisma.accountStatSnapshot.create({
        data: {
          workspaceId: account.workspaceId,
          socialAccountId: account.id,
          status,
          note: notes.join(" ") || null,
          followers: followers.followers,
          followersSource: followers.source,
          postsRead: posts.length,
          ...totals,
          posts: posts as unknown as Prisma.InputJsonValue,
        },
      });

      // Fill the numbers on posts Sozal published, so the Analytics page has them too.
      for (const post of posts) {
        if (!post.url) continue;
        await prisma.postTarget.updateMany({
          where: { socialAccountId: account.id, platformUrl: post.url },
          data: { views: post.views, likes: post.likes, comments: post.comments, shares: post.shares, metricsSyncedAt: new Date() },
        });
      }
      ok += 1;
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message.slice(0, 300) : "unknown error";
      console.error("[sozal] stats sync failed", account.id, message);
      await prisma.accountStatSnapshot
        .create({ data: { workspaceId: account.workspaceId, socialAccountId: account.id, status: "error", note: message } })
        .catch(() => undefined);
    }
  }
  return { accounts: accounts.length, ok, failed, mode: adapter.mode };
}
