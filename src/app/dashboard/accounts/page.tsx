import { AccountManager } from "@/components/account-manager";
import { InlineError } from "@/components/inline-error";
import { REMOVED_BY_YOU, shownHealth } from "@/lib/account-health";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { load } from "@/lib/load";
import { postForMeMode } from "@/lib/postforme";
import { JOBS } from "@/lib/jobs/handlers";
import { runTracked } from "@/lib/jobs/orchestrator";
import { syncWorkspaceAccounts } from "@/lib/sync-accounts";

export const metadata = { title: "Accounts" };

export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ connected?: string; network?: string; reason?: string; pick?: string; ids?: string; prev?: string; added?: string }> }) {
  const user = await requireUser();
  const { current, memberships, all, scope } = await resolveWorkspace(user.id);
  if (!current) return null;
  const params = await searchParams;
  if (postForMeMode() === "live") {
    for (const member of memberships) {
      if (!hasRole(member.role, "ADMIN")) continue;
      // Recorded in JobRun only when it changed something or failed.
      await runTracked({
        name: JOBS.accountSync,
        kind: "accounts",
        workspaceId: member.workspaceId,
        handler: () => syncWorkspaceAccounts(member.workspaceId),
        isNoop: (result) => result.synced === 0,
      });
    }
  }
  const loaded = await load("accounts", () =>
    prisma.socialAccount.findMany({
      where: {
        workspaceId: { in: scope.map((member) => member.workspaceId) },
        // Hide pages the admin chose not to keep; keep every other row, including null details.
        OR: [{ health: { not: "DISCONNECTED" } }, { healthDetail: null }, { healthDetail: { not: REMOVED_BY_YOU } }],
      },
      orderBy: { connectedAt: "desc" },
    }),
  );
  if (!loaded.ok) {
    return (
      <div className="space-y-4">
        <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Accounts</h1>
        <InlineError title="Couldn't load accounts." message={loaded.message} hint={loaded.hint} reference={loaded.reference} retryHref="/dashboard/accounts" />
      </div>
    );
  }
  const accounts = loaded.data;
  // Accounts that just came in from a Facebook or LinkedIn connect, for the "which ones?" picker.
  const pickPlatform = params.pick === "facebook" ? "FACEBOOK" : params.pick === "linkedin" ? "LINKEDIN" : null;
  const pickIds =
    pickPlatform && params.ids
      ? params.ids.split(",").map((id) => id.trim()).filter(Boolean).slice(0, 50)
      : [];
  const prevIds = new Set(params.prev ? params.prev.split(",").map((id) => id.trim()).filter(Boolean).slice(0, 50) : []);
  const pickPages = pickIds.length
    ? accounts.filter(
        (account) =>
          account.platform === pickPlatform &&
          account.health !== "DISCONNECTED" &&
          account.postformeAccountId !== null &&
          pickIds.includes(account.postformeAccountId),
      )
    : [];
  return (
    <AccountManager
      demo={postForMeMode() === "mock"}
      canManage={!all && hasRole(current.role, "ADMIN")}
      added={params.added === "1"}
      sameAccount={params.added === "same"}
      sameNetwork={params.network}
      failed={params.connected === "failed"}
      failedNetwork={params.network}
      failedReason={params.reason}
      pickPlatform={pickPlatform ?? undefined}
      pickPages={pickPages.length > 1 ? pickPages.map((account) => ({ id: account.id, name: account.displayName || account.username, existing: account.postformeAccountId !== null && prevIds.has(account.postformeAccountId) })) : []}
      accounts={accounts.map((account) => ({
        id: account.id,
        platform: account.platform,
        username: account.username,
        displayName: account.displayName,
        avatarUrl: account.avatarUrl,
        health: shownHealth(account),
        healthDetail: account.loginFailedAt ? "The network refused the last post: this login is no longer valid. Reconnect it." : account.healthDetail,
      }))}
    />
  );
}
