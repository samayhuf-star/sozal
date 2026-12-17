import "server-only";

import type { Prisma } from "@prisma/client";

import { checkAccountHealth } from "@/lib/account-health-check";
import { prisma } from "@/lib/db";
import { notifyWorkspace } from "@/lib/notifications";
import { sameStoredPost } from "@/lib/post-match";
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
  const byWorkspace = new Map<string, { ok: number; failed: number; errors: string[] }>();
  const tally = (id: string) => {
    const entry = byWorkspace.get(id) ?? { ok: 0, failed: 0, errors: [] };
    byWorkspace.set(id, entry);
    return entry;
  };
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
        caption: post.caption.slice(0, 100).replace(/\u0000/g, "").replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, ""),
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
      // Match by URL or numeric post id: Facebook's feed returns /reel/<id> where /videos/<id> was stored.
      const mine = await prisma.postTarget.findMany({
        where: { socialAccountId: account.id, platformUrl: { not: null } },
        select: { id: true, platformUrl: true },
      });
      for (const post of posts) {
        if (!post.url) continue;
        const ids = mine.filter((target) => sameStoredPost(target.platformUrl, post.url)).map((target) => target.id);
        if (ids.length === 0) continue;
        await prisma.postTarget.updateMany({
          where: { id: { in: ids } },
          data: { views: post.views, likes: post.likes, comments: post.comments, shares: post.shares, metricsSyncedAt: new Date() },
        });
      }
      ok += 1;
      tally(account.workspaceId).ok += 1;
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message.slice(0, 300) : "unknown error";
      tally(account.workspaceId).failed += 1;
      tally(account.workspaceId).errors.push(`${account.platform} @${account.username}: ${message.slice(0, 120)}`);
      console.error("[sozal] stats sync failed", account.id, message);
      await prisma.accountStatSnapshot
        .create({ data: { workspaceId: account.workspaceId, socialAccountId: account.id, status: "error", note: message } })
        .catch(() => undefined);
    }
  }
  return { accounts: accounts.length, ok, failed, mode: adapter.mode, byWorkspace: Object.fromEntries(byWorkspace) };
}

/**
 * The stats job: refresh connection status (live Post for Me check), take one reading of every
 * account, then tell each brand how it went. Throws when every account failed so the orchestrator retries.
 */
export async function syncStatsTracked(workspaceId?: string) {
  const health = await checkAccountHealth({ workspaceIds: workspaceId ? [workspaceId] : undefined, force: true }).catch((error) => {
    console.error("[sozal] health check before stats", error instanceof Error ? error.message : error);
    return null;
  });
  const result = await syncStats(workspaceId);
  const day = new Date().toISOString().slice(0, 10);
  for (const [id, counts] of Object.entries(result.byWorkspace)) {
    if (counts.failed > 0) {
      await notifyWorkspace(id, {
        kind: "SYNC_FAILED",
        severity: counts.ok === 0 ? "error" : "warning",
        title: `Stats sync: ${counts.failed} account${counts.failed === 1 ? "" : "s"} couldn't be read`,
        body: counts.errors.slice(0, 3).join(" · "),
        actionUrl: "/dashboard/stats",
        actionLabel: "Open Stats",
        dedupeKey: `stats-failed:${id}:${day}`,
      });
    } else {
      await notifyWorkspace(id, {
        kind: "SYNC_DONE",
        severity: "success",
        title: `Stats updated for ${counts.ok} account${counts.ok === 1 ? "" : "s"}`,
        actionUrl: "/dashboard/stats",
        actionLabel: "Open Stats",
        dedupeKey: `stats-done:${id}:${day}`,
      });
    }
  }
  if (result.accounts > 0 && result.ok === 0) throw new Error(`Stats sync failed for all ${result.accounts} accounts.`);
  return { accounts: result.accounts, ok: result.ok, failed: result.failed, mode: result.mode, health };
}
