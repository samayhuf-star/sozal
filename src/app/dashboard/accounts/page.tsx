import { AccountManager } from "@/components/account-manager";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { postForMeMode } from "@/lib/postforme";

export default async function AccountsPage() {
  const user = await requireUser();
  const { current } = await resolveWorkspace(user.id);
  if (!current) return null;
  const accounts = await prisma.socialAccount.findMany({
    where: { workspaceId: current.workspaceId },
    orderBy: { connectedAt: "desc" },
  });
  return (
    <AccountManager
      demo={postForMeMode() === "mock"}
      canManage={hasRole(current.role, "ADMIN")}
      accounts={accounts.map((account) => ({
        id: account.id,
        platform: account.platform,
        username: account.username,
        displayName: account.displayName,
        health: account.health,
        healthDetail: account.healthDetail,
      }))}
    />
  );
}
