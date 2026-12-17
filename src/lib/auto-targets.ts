import "server-only";

import type { MediaKind } from "@prisma/client";

import { AUTO_TARGET_HEALTH, selectAutoTargets } from "@/lib/auto-target-rules";
import { prisma } from "@/lib/db";

export { acceptsMedia } from "@/lib/auto-target-rules";

/** Automatic jobs get every connected publishable account of the brand, not a stale caller-supplied subset. */
export async function automaticTargetAccounts(workspaceId: string, mediaKinds: MediaKind[]) {
  const accounts = await prisma.socialAccount.findMany({
    where: {
      workspaceId,
      health: { in: AUTO_TARGET_HEALTH },
      disconnectedAt: null,
      postformeAccountId: { not: null },
    },
    select: { id: true, platform: true, username: true, health: true, disconnectedAt: true, postformeAccountId: true },
  });
  return selectAutoTargets(accounts, mediaKinds).map(({ id, platform, username }) => ({ id, platform, username }));
}
