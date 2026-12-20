import type { Metadata } from "next";

import { AppShell } from "@/components/app-shell";
import { CreateWorkspace } from "@/components/create-workspace";
import { prisma } from "@/lib/db";
import { dashboardAlerts, type DashboardAlert } from "@/lib/alerts";
import { requireUser, resolveWorkspace, userIsAdmin } from "@/lib/auth";
import { brandLimitMessage } from "@/lib/entitlements";
import { alertNotifications } from "@/lib/alert-notifications";
import { latestNotifications, toNotificationView, unreadCount, type NotificationView } from "@/lib/notifications";
import { postForMeMode } from "@/lib/postforme";
import { listChannels } from "@/lib/youtube/channels";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Dashboard",
  robots: { index: false, follow: false },
};

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const { memberships, current, all, scope } = await resolveWorkspace(user.id);
  if (!current) return <CreateWorkspace />;

  const canCreateBrand = true;
  const limitMessage = brandLimitMessage();
  const isAdmin = userIsAdmin(user);
  const demo = postForMeMode() === "mock";

  // The bell and banners must never take the whole dashboard down.
  let notifications: NotificationView[] = [];
  let unread = 0;
  let alerts: DashboardAlert[] = [];
  const [notes, count, computed] = await Promise.allSettled([
    latestNotifications(user.id, { take: 20 }),
    unreadCount(user.id),
    dashboardAlerts({
      workspaceIds: scope.map((member) => member.workspaceId),
      brandNames: new Map(memberships.map((member) => [member.workspaceId, member.workspace.name])),
      showBrand: all,
      isAdmin,
      demo,
    }),
  ]);
  if (notes.status === "fulfilled") notifications = notes.value.map(toNotificationView);
  else console.error("[sozal] notifications for header", notes.reason);
  if (count.status === "fulfilled") unread = count.value;
  if (computed.status === "fulfilled") {
    alerts = computed.value;
    try {
      const dismissed = new Set((await prisma.dismissedAlert.findMany({ where: { userId: user.id }, select: { alertId: true } })).map((row) => row.alertId));
      // Failed-posts banner dismissal is tracked per post (Post.failureDismissedAt), so older per-user hides of "failed:N" no longer apply.
      alerts = alerts.filter((alert) => alert.id.startsWith("failed:") || !dismissed.has(alert.id));
      // Mirror active red/amber alerts into the bell so they are not lost once seen.
      const mirrored = await alertNotifications(user.id, alerts);
      if (mirrored > 0) {
        const [freshNotes, freshCount] = await Promise.all([latestNotifications(user.id, { take: 20 }), unreadCount(user.id)]);
        notifications = freshNotes.map(toNotificationView);
        unread = freshCount;
      }
    } catch (error) {
      console.error("[sozal] alert dismiss/mirror", error);
    }
  } else console.error("[sozal] dashboard alerts", computed.reason);

  // The My Channels submenu: database only, and it must never take the dashboard down.
  let channels: Array<{ key: string; kind: "oauth" | "public"; name: string; handle: string | null; avatarUrl: string | null; brandName: string }> = [];
  try {
    channels = (await listChannels(scope.map((member) => ({ id: member.workspaceId, name: member.workspace.name })))).map((channel) => ({
      key: channel.key,
      kind: channel.kind,
      name: channel.name,
      handle: channel.handle,
      avatarUrl: channel.avatarUrl,
      brandName: channel.brandName,
    }));
  } catch (error) {
    console.error("[sozal] channel submenu", error);
  }

  return (
    <AppShell
      user={{ email: user.email, name: user.name, isAdmin }}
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
      demo={demo}
      canCreateBrand={canCreateBrand}
      brandLimitMessage={limitMessage}
      notifications={notifications}
      unread={unread}
      alerts={alerts}
      channels={channels}
    >
      {children}
    </AppShell>
  );
}
