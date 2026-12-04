import type { Metadata } from "next";

import { AppShell } from "@/components/app-shell";
import { CreateWorkspace } from "@/components/create-workspace";
import { requireUser, resolveWorkspace, userIsAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { brandLimitMessage, entitlementsFor } from "@/lib/entitlements";
import { postForMeMode } from "@/lib/postforme";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Dashboard",
  robots: { index: false, follow: false },
};

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const { memberships, current, all } = await resolveWorkspace(user.id);
  if (!current) return <CreateWorkspace />;

  const billing = await prisma.billingAccount.findUnique({ where: { ownerUserId: user.id } });
  const entitlements = billing ? entitlementsFor(billing, user.email) : null;
  const ownedCount = billing ? await prisma.workspace.count({ where: { billingAccountId: billing.id } }) : 0;
  const canCreateBrand = entitlements ? ownedCount < entitlements.workspaces : true;
  const limitMessage = entitlements
    ? brandLimitMessage(entitlements)
    : "Upgrade to add more brands.";

  return (
    <AppShell
      user={{ email: user.email, name: user.name, isAdmin: userIsAdmin(user) }}
      memberships={memberships.map((member) => ({
        id: member.workspaceId,
        name: member.workspace.name,
        role: member.role,
        logoUrl: member.workspace.logoUrl,
      }))}
      workspace={{
        id: current.workspaceId,
        name: current.workspace.name,
        role: current.role,
        logoUrl: current.workspace.logoUrl,
      }}
      all={all}
      demo={postForMeMode() === "mock"}
      canCreateBrand={canCreateBrand}
      brandLimitMessage={limitMessage}
    >
      {children}
    </AppShell>
  );
}
