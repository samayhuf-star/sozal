import "server-only";

import { prisma } from "@/lib/db";
import { postForMe } from "@/lib/postforme";

function today() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/**
 * Stores one follower snapshot per connected account per day and refreshes
 * likes/comments/views/shares on published posts. Only numbers the network
 * actually reported are written; nothing is estimated.
 */
export async function syncAnalytics() {
  const adapter = postForMe();
  if (adapter.mode !== "live") return { accounts: 0, snapshots: 0, targets: 0, errors: 0, skipped: "mock mode" as const };

  const accounts = await prisma.socialAccount.findMany({
    where: { disconnectedAt: null, postformeAccountId: { not: null } },
    select: { id: true, postformeAccountId: true, workspaceId: true },
  });

  const day = today();
  let snapshots = 0;
  let targets = 0;
  let errors = 0;

  for (const account of accounts) {
    const remoteId = account.postformeAccountId;
    if (!remoteId) continue;
    try {
      const stats = await adapter.getAccountStats(remoteId);
      if (stats) {
        await prisma.accountMetricSnapshot.upsert({
          where: { socialAccountId_day: { socialAccountId: account.id, day } },
          create: { socialAccountId: account.id, day, ...stats },
          update: stats,
        });
        snapshots += 1;
      }

      const feed = await adapter.getFeedMetrics(remoteId);
      for (const item of feed) {
        if (!item.platformUrl || !item.metrics) continue;
        const result = await prisma.postTarget.updateMany({
          where: { socialAccountId: account.id, platformUrl: item.platformUrl },
          data: {
            likes: item.metrics.likes ?? null,
            comments: item.metrics.comments ?? null,
            views: item.metrics.views ?? null,
            shares: item.metrics.shares ?? null,
            metricsSyncedAt: new Date(),
          },
        });
        targets += result.count;
      }
    } catch (error) {
      errors += 1;
      console.error("[sozal] analytics sync failed for account", account.id, error instanceof Error ? error.message : error);
    }
  }

  return { accounts: accounts.length, snapshots, targets, errors, skipped: null };
}
