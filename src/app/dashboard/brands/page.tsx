import { BrandsManager } from "@/components/brands-manager";
import { REMOVED_BY_YOU } from "@/lib/account-health";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { brandLimitMessage, entitlementsFor } from "@/lib/entitlements";
import { postForMeMode } from "@/lib/postforme";
import { syncWorkspaceAccounts } from "@/lib/sync-accounts";

export const metadata = { title: "Brands" };

export default async function BrandsPage({ searchParams }: { searchParams: Promise<{ edit?: string; added?: string; connected?: string; network?: string; reason?: string }> }) {
  const params = await searchParams;
  const user = await requireUser();
  const { memberships, current } = await resolveWorkspace(user.id);
  if (!current) return null;

  if (postForMeMode() === "live") {
    for (const member of memberships) {
      if (!hasRole(member.role, "ADMIN")) continue;
      await syncWorkspaceAccounts(member.workspaceId).catch(() => undefined);
    }
  }

  const billing = await prisma.billingAccount.findUnique({ where: { ownerUserId: user.id } });
  const entitlements = entitlementsFor();
  const ownedCount = billing ? await prisma.workspace.count({ where: { billingAccountId: billing.id } }) : 0;

  const workspaceIds = memberships.map((member) => member.workspaceId);
  const connected = workspaceIds.length
    ? await prisma.socialAccount.findMany({
        // Every account the editor can reconnect; the pages an admin chose not to keep stay hidden.
        where: { workspaceId: { in: workspaceIds }, OR: [{ health: { not: "DISCONNECTED" } }, { healthDetail: null }, { healthDetail: { not: REMOVED_BY_YOU } }] },
        select: { id: true, workspaceId: true, platform: true, username: true, displayName: true, avatarUrl: true, health: true, healthDetail: true },
        orderBy: [{ connectedAt: "asc" }, { username: "asc" }],
      })
    : [];
  const accountsByWorkspace = new Map<string, typeof connected>();
  for (const account of connected) {
    const list = accountsByWorkspace.get(account.workspaceId) ?? [];
    list.push(account);
    accountsByWorkspace.set(account.workspaceId, list);
  }

  return (
    <BrandsManager
      currentId={current.workspaceId}
      brands={memberships.map((member) => ({
        id: member.workspaceId,
        name: member.workspace.name,
        timezone: member.workspace.timezone,
        description: member.workspace.description,
        logoUrl: member.workspace.logoUrl,
        role: member.role,
        accounts: (accountsByWorkspace.get(member.workspaceId) ?? [])
          .filter((account) => account.health !== "DISCONNECTED")
          .map((account) => ({ id: account.id, platform: account.platform, username: account.username })),
        allAccounts: (accountsByWorkspace.get(member.workspaceId) ?? []).map((account) => ({
          id: account.id,
          platform: account.platform,
          username: account.username,
          displayName: account.displayName,
          avatarUrl: account.avatarUrl,
          health: account.health,
          healthDetail: account.healthDetail,
        })),
      }))}
      initialEditId={params.edit && memberships.some((member) => member.workspaceId === params.edit) ? params.edit : null}
      notice={{ added: params.added, connected: params.connected, network: params.network, reason: params.reason }}
      canCreate
      limitMessage={brandLimitMessage(entitlements)}
      used={ownedCount}
      limit={entitlements.workspaces}
      planName={entitlements.planName}
    />
  );
}
