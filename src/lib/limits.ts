import "server-only";

import { prisma } from "@/lib/db";
import { monthKey } from "@/lib/time";

export async function consumeRateLimit(key: string, limit: number, windowMs: number) {
  const now = new Date();
  const bucket = await prisma.rateLimitBucket.findUnique({ where: { key } });
  if (!bucket || now.getTime() - bucket.windowStart.getTime() > windowMs) {
    await prisma.rateLimitBucket.upsert({
      where: { key },
      create: { key, count: 1, windowStart: now },
      update: { count: 1, windowStart: now },
    });
    return true;
  }
  if (bucket.count >= limit) return false;
  await prisma.rateLimitBucket.update({ where: { key }, data: { count: { increment: 1 } } });
  return true;
}

export async function rollUsagePeriod(workspaceId: string, timeZone: string) {
  const workspace = await prisma.workspace.findUnique({ where: { id: workspaceId } });
  if (!workspace) return null;
  if (monthKey(workspace.usagePeriodStart, timeZone) !== monthKey(new Date(), timeZone)) {
    return prisma.workspace.update({
      where: { id: workspaceId },
      data: { usagePeriodStart: new Date(), postsThisPeriod: 0 },
    });
  }
  return workspace;
}

/**
 * Monthly post quota check. Notifies the brand at 80% and 100% (deduped per month) and
 * returns the usage for the alerts banner. With the internal unlimited plan this is a no-op.
 */
export async function checkQuota(workspaceId: string) {
  const [{ entitlementsFor }, { notifyWorkspace }] = await Promise.all([import("@/lib/entitlements"), import("@/lib/notifications")]);
  const workspace = await prisma.workspace.findUnique({ where: { id: workspaceId }, include: { billingAccount: true } });
  if (!workspace) return null;
  const limit = entitlementsFor(workspace.billingAccount).monthlyPosts;
  if (!Number.isFinite(limit) || limit <= 0) return { used: workspace.postsThisPeriod, limit: null, ratio: 0 };
  const used = workspace.postsThisPeriod;
  const ratio = used / limit;
  const month = monthKey(new Date(), workspace.timezone);
  if (ratio >= 1) {
    await notifyWorkspace(workspaceId, {
      kind: "QUOTA",
      severity: "error",
      title: `${workspace.name} used all ${limit} posts this month`,
      body: "New posts can't be scheduled until next month or an upgrade.",
      actionUrl: "/dashboard/billing",
      actionLabel: "See usage",
      dedupeKey: `quota:${workspaceId}:${month}:100`,
    });
  } else if (ratio >= 0.8) {
    await notifyWorkspace(workspaceId, {
      kind: "QUOTA",
      severity: "warning",
      title: `${workspace.name} used ${used} of ${limit} posts this month`,
      actionUrl: "/dashboard/billing",
      actionLabel: "See usage",
      dedupeKey: `quota:${workspaceId}:${month}:80`,
    });
  }
  return { used, limit, ratio };
}

/** Read-only check: true when `key` already has `limit` hits inside the window. Does not count a hit. */
export async function isRateLimited(key: string, limit: number, windowMs: number) {
  const bucket = await prisma.rateLimitBucket.findUnique({ where: { key } });
  if (!bucket) return false;
  if (Date.now() - bucket.windowStart.getTime() > windowMs) return false;
  return bucket.count >= limit;
}
