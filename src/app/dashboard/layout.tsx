import type { Metadata } from "next";

import { AppShell } from "@/components/app-shell";
import { CreateWorkspace } from "@/components/create-workspace";
import { requireUser, resolveWorkspace, userIsAdmin } from "@/lib/auth";
import { brandLimitMessage } from "@/lib/entitlements";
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

  const canCreateBrand = true;
  const limitMessage = brandLimitMessage();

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
