import "server-only";

import type { DashboardAlert } from "@/lib/alerts";
import { notifyUser, type NotificationKind } from "@/lib/notifications";

function kindOf(id: string): NotificationKind {
  if (id.startsWith("account:")) return id.endsWith(":EXPIRED") || id.endsWith(":expired") ? "TOKEN_EXPIRED" : "ACCOUNT_DISCONNECTED";
  if (id.startsWith("failed:")) return "POST_FAILED";
  if (id.startsWith("dead:")) return "JOB_FAILED";
  if (id.startsWith("quota:")) return "QUOTA";
  return "INFO";
}

/** Copy active error/warning banners into the user's notifications (once per alert per 24h, by dedupe key). Returns how many were new. */
export async function alertNotifications(userId: string, alerts: DashboardAlert[]) {
  let created = 0;
  for (const alert of alerts) {
    if (alert.level === "info") continue;
    const row = await notifyUser(userId, {
      kind: kindOf(alert.id),
      severity: alert.level === "error" ? "error" : "warning",
      title: alert.message,
      actionUrl: alert.actionUrl ?? null,
      actionLabel: alert.actionLabel ?? null,
      dedupeKey: `alert:${alert.id}`,
    });
    if (row) created += 1;
  }
  return created;
}
