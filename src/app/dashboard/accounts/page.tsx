import { AccountManager } from "@/components/account-manager";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { postForMeMode } from "@/lib/postforme";
import { syncWorkspaceAccounts } from "@/lib/sync-accounts";

export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ connected?: string; network?: string; reason?: string }> }) {
  const user = await requireUser();
  const { current, memberships } = await resolveWorkspace(user.id);
  if (!current) return null;
  const params = await searchParams;
  if (postForMeMode() === "live") {
    for (const member of memberships) {
      if (!hasRole(member.role, "ADMIN")) continue;
      await syncWorkspaceAccounts(member.workspaceId).catch(() => undefined);
    }
  }
  const accounts = await prisma.socialAccount.findMany({
    where: { workspaceId: current.workspaceId },
    orderBy: { connectedAt: "desc" },
  });
  return (
    <AccountManager
      demo={postForMeMode() === "mock"}
      canManage={hasRole(current.role, "ADMIN")}
      failed={params.connected === "failed"}
      failedNetwork={params.network}
      failedReason={params.reason}
      accounts={accounts.map((account) => ({
        id: account.id,
        platform: account.platform,
        username: account.username,
        displayName: account.displayName,
        avatarUrl: account.avatarUrl,
        health: account.health,
        healthDetail: account.healthDetail,
      }))}
    />
  );
}
