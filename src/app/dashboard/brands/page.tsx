import { BrandsManager } from "@/components/brands-manager";
import { requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { brandLimitMessage, entitlementsFor } from "@/lib/entitlements";

export default async function BrandsPage() {
  const user = await requireUser();
  const { memberships, current } = await resolveWorkspace(user.id);
  if (!current) return null;

  const billing = await prisma.billingAccount.findUnique({ where: { ownerUserId: user.id } });
  const entitlements = billing ? entitlementsFor(billing, user.email) : null;
  const ownedCount = billing ? await prisma.workspace.count({ where: { billingAccountId: billing.id } }) : 0;

  return (
    <BrandsManager
      currentId={current.workspaceId}
      brands={memberships.map((member) => ({
        id: member.workspaceId,
        name: member.workspace.name,
        timezone: member.workspace.timezone,
        logoUrl: member.workspace.logoUrl,
        role: member.role,
      }))}
      canCreate={entitlements ? ownedCount < entitlements.workspaces : true}
      limitMessage={entitlements ? brandLimitMessage(entitlements) : "Upgrade to add more brands."}
      used={ownedCount}
      limit={entitlements?.workspaces ?? 1}
      planName={entitlements?.planName ?? "Trial"}
    />
  );
}
