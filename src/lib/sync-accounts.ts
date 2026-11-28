import "server-only";

import { healthFromRemoteStatus } from "@/lib/account-health";
import { prisma } from "@/lib/db";
import { entitlementsFor } from "@/lib/entitlements";
import { platformFromApi } from "@/lib/platforms";
import { postForMe } from "@/lib/postforme";

export async function syncWorkspaceAccounts(workspaceId: string) {
  const adapter = postForMe();
  if (adapter.mode !== "live") return { synced: 0, live: false as const };

  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    include: { billingAccount: { include: { owner: { select: { email: true } } } } },
  });
  if (!workspace) return { synced: 0, live: true as const };

  const { accounts, complete } = await adapter.listAccounts();
  const relevant = accounts.filter((remote) => !remote.externalId || remote.externalId === workspaceId);
  const seen = new Set<string>();
  let synced = 0;

  for (const remote of relevant) {
    const platform = platformFromApi(remote.platform);
    if (!platform) continue;
    seen.add(remote.id);
    const health = healthFromRemoteStatus(remote.status);
    const existing = await prisma.socialAccount.findFirst({
      where: { workspaceId, postformeAccountId: remote.id },
    });
    if (existing) {
      await prisma.socialAccount.update({
        where: { id: existing.id },
        data: {
          platform: platform.id,
          displayName: remote.displayName,
          username: remote.username,
          avatarUrl: remote.avatarUrl,
          health,
          healthDetail: remote.status,
          disconnectedAt: health === "DISCONNECTED" ? existing.disconnectedAt ?? new Date() : null,
        },
      });
      synced += 1;
      continue;
    }
    if (remote.externalId !== workspaceId || health === "DISCONNECTED") continue;
    const entitlements = entitlementsFor(workspace.billingAccount, workspace.billingAccount.owner?.email);
    const connected = await prisma.socialAccount.count({
      where: { workspaceId, health: { not: "DISCONNECTED" } },
    });
    if (connected >= entitlements.accountsPerWorkspace) continue;
    await prisma.socialAccount.create({
      data: {
        workspaceId,
        platform: platform.id,
        postformeAccountId: remote.id,
        displayName: remote.displayName,
        username: remote.username,
        avatarUrl: remote.avatarUrl,
        health,
        healthDetail: remote.status,
      },
    });
    synced += 1;
  }

  if (complete) {
    const locals = await prisma.socialAccount.findMany({
      where: { workspaceId, postformeAccountId: { not: null }, health: { not: "DISCONNECTED" } },
    });
    for (const local of locals) {
      if (!local.postformeAccountId || seen.has(local.postformeAccountId) || local.postformeAccountId.startsWith("mock_")) continue;
      await prisma.socialAccount.update({
        where: { id: local.id },
        data: { health: "RECONNECT", healthDetail: "Sign in again to refresh this account." },
      });
    }
  }

  return { synced, live: true as const };
}
