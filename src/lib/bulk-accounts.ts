import "server-only";

import { prisma } from "@/lib/db";
import { isPublishableAccount } from "@/lib/bulk-posts";

/** Accounts the bulk-edit dialog may offer: connected, publishable accounts of the given brands. */
export async function bulkAccountsFor(workspaceIds: string[]) {
  if (workspaceIds.length === 0) return [];
  const accounts = await prisma.socialAccount.findMany({
    where: { workspaceId: { in: workspaceIds }, disconnectedAt: null },
    select: { id: true, workspaceId: true, platform: true, username: true, health: true, disconnectedAt: true, postformeAccountId: true },
    orderBy: [{ platform: "asc" }, { username: "asc" }],
  });
  return accounts.filter(isPublishableAccount).map(({ id, workspaceId, platform, username }) => ({ id, workspaceId, platform, username }));
}
