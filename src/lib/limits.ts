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
