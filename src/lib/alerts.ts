import "server-only";

import { currentProblem, MOVED_TO_ANOTHER_BRAND, REMOVED_BY_YOU } from "@/lib/account-health";
import { prisma } from "@/lib/db";
import { checkQuota } from "@/lib/limits";
import { platformById } from "@/lib/platforms";

export type AlertLevel = "info" | "warning" | "error";

export type DashboardAlert = {
  id: string;
  level: AlertLevel;
  message: string;
  actionLabel?: string;
  actionUrl?: string;
  /** Label for the dismiss button shown next to the action (defaults to the × icon). */
  dismissLabel?: string;
  /** When true, dismissing writes to the database instead of hiding the alert for this user. */
  dismissPersists?: boolean;
};

const USER_DISCONNECTED = new Set(["Disconnected", REMOVED_BY_YOU, MOVED_TO_ANOTHER_BRAND, "Reminders by email"]);
const DAY = 86_400_000;

/**
 * Persistent banners above dashboard content, computed per scope (current brand, or every brand
 * on the All tab): broken/expiring connections, failed posts, quota and dead-lettered jobs.
 */
export async function dashboardAlerts(input: { workspaceIds: string[]; brandNames: Map<string, string>; showBrand: boolean; isAdmin: boolean; demo: boolean }) {
  const { workspaceIds } = input;
  const alerts: DashboardAlert[] = [];
  if (workspaceIds.length === 0) return alerts;
  const now = Date.now();
  const brandSuffix = (id: string) => (input.showBrand ? ` (${input.brandNames.get(id) ?? "brand"})` : "");

  const [accounts, failed, dead] = await Promise.all([
    prisma.socialAccount.findMany({
      where: {
        workspaceId: { in: workspaceIds },
        platform: { not: "QUORA" },
        OR: [
          { health: "ERROR" },
          { loginFailedAt: { not: null }, health: { not: "DISCONNECTED" } },
          { health: { in: ["EXPIRING", "RECONNECT"] }, platform: { notIn: ["X", "YOUTUBE"] } },
          { health: "DISCONNECTED", disconnectedAt: { gte: new Date(now - 30 * DAY) } },
          { health: "HEALTHY", platform: { notIn: ["X", "YOUTUBE"] }, tokenExpiresAt: { lt: new Date(now + 7 * DAY) } },
        ],
      },
      orderBy: { updatedAt: "desc" },
      take: 20,
    }),
    prisma.post.findMany({
      where: {
        workspaceId: { in: workspaceIds },
        status: { in: ["FAILED", "PARTIAL"] },
        updatedAt: { gte: new Date(now - 7 * DAY) },
        // Failures the user dismissed from this banner stay dismissed (DB-backed) until the post fails again.
        failureDismissedAt: null,
      },
      select: { id: true },
    }),
    prisma.jobRun.count({
      where: {
        status: "DEAD",
        dismissedAt: null,
        OR: [{ workspaceId: { in: workspaceIds } }, ...(input.isAdmin ? [{ workspaceId: null }] : [])],
      },
    }),
  ]);

  for (const account of accounts) {
    if (account.health === "DISCONNECTED" && USER_DISCONNECTED.has(account.healthDetail ?? "")) continue;
    const network = platformById(account.platform)?.label ?? account.platform;
    const handle = account.username.startsWith("@") ? account.username : `@${account.username}`;
    const expiring = !account.loginFailedAt && (account.health === "EXPIRING" || (account.health === "HEALTHY" && account.tokenExpiresAt));
    const locked = currentProblem(account) === "locked";
    const expiresOn = account.tokenExpiresAt ? account.tokenExpiresAt.toISOString().slice(0, 10) : null;
    alerts.push({
      id: `account:${account.id}:${account.loginFailedAt ? "LOGIN" : account.health}`,
      level: expiring ? "warning" : "error",
      message: expiring
        ? `${network} ${handle}${brandSuffix(account.workspaceId)} access expires${expiresOn ? ` on ${expiresOn}` : " soon"}.`
        : locked
          ? `${network} ${handle}${brandSuffix(account.workspaceId)} is locked by the network. Log in there and unlock it.`
          : account.loginFailedAt
            ? `${network} ${handle}${brandSuffix(account.workspaceId)} needs reconnecting. The network is refusing its posts.`
            : `${network} ${handle}${brandSuffix(account.workspaceId)} is disconnected. Posts to it will fail.`,
      actionLabel: locked ? "See account" : "Reconnect",
      actionUrl: "/dashboard/accounts",
    });
  }

  if (failed.length > 0) {
    alerts.push({
      id: `failed:${failed.length}`,
      level: "error",
      message: `${failed.length} post${failed.length === 1 ? "" : "s"} failed to publish in the last 7 days.`,
      actionLabel: "Review",
      // Opens the failed-posts review panel (retry / reschedule / edit / delete / dismiss per post).
      actionUrl: "?failed=review",
      dismissLabel: "Dismiss all",
      dismissPersists: true,
    });
  }

  for (const id of workspaceIds) {
    const quota = await checkQuota(id).catch(() => null);
    if (!quota?.limit || quota.ratio < 0.8) continue;
    alerts.push({
      id: `quota:${id}:${quota.ratio >= 1 ? "full" : "near"}`,
      level: quota.ratio >= 1 ? "error" : "warning",
      message:
        quota.ratio >= 1
          ? `${input.brandNames.get(id) ?? "This brand"} used all ${quota.limit} posts this month.`
          : `${input.brandNames.get(id) ?? "This brand"} used ${quota.used} of ${quota.limit} posts this month.`,
      actionLabel: quota.ratio >= 1 ? "Upgrade" : "See usage",
      actionUrl: "/dashboard/billing",
    });
  }

  if (dead > 0) {
    alerts.push({
      id: `dead:${dead}`,
      level: "error",
      message: `${dead} background job${dead === 1 ? "" : "s"} stopped after repeated failures.`,
      actionLabel: "View jobs",
      actionUrl: "/dashboard/settings/jobs?tab=dead",
    });
  }

  if (input.demo) {
    alerts.push({ id: "demo-mode", level: "info", message: "Preview mode: posts stay in Sozal and are not sent to the networks." });
  }

  const order: Record<AlertLevel, number> = { error: 0, warning: 1, info: 2 };
  return alerts.sort((a, b) => order[a.level] - order[b.level]);
}
