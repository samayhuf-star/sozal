import { BrandsManager } from "@/components/brands-manager";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { brandLimitMessage, entitlementsFor } from "@/lib/entitlements";
import { postForMeMode } from "@/lib/postforme";
import { syncWorkspaceAccounts } from "@/lib/sync-accounts";

export default async function BrandsPage() {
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
  const entitlements = billing ? entitlementsFor(billing, user.email) : null;
  const ownedCount = billing ? await prisma.workspace.count({ where: { billingAccountId: billing.id } }) : 0;

  const workspaceIds = memberships.map((member) => member.workspaceId);
  const connected = workspaceIds.length
    ? await prisma.socialAccount.findMany({
        where: { workspaceId: { in: workspaceIds }, health: { not: "DISCONNECTED" } },
        select: { id: true, workspaceId: true, platform: true, username: true },
        orderBy: [{ connectedAt: "asc" }, { username: "asc" }],
      })
    : [];
  const accountsByWorkspace = new Map<string, { id: string; platform: string; username: string }[]>();
  for (const account of connected) {
    const list = accountsByWorkspace.get(account.workspaceId) ?? [];
    list.push({ id: account.id, platform: account.platform, username: account.username });
    accountsByWorkspace.set(account.workspaceId, list);
  }

  return (
    <BrandsManager
      currentId={current.workspaceId}
      brands={memberships.map((member) => ({
        id: member.workspaceId,
        name: member.workspace.name,
        timezone: member.workspace.timezone,
        logoUrl: member.workspace.logoUrl,
        role: member.role,
        accounts: accountsByWorkspace.get(member.workspaceId) ?? [],
      }))}
      canCreate={entitlements ? ownedCount < entitlements.workspaces : true}
      limitMessage={entitlements ? brandLimitMessage(entitlements) : "Upgrade to add more brands."}
      used={ownedCount}
      limit={entitlements?.workspaces ?? 1}
      planName={entitlements?.planName ?? "Trial"}
    />
  );
}
