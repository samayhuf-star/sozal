"use server";

import { revalidatePath } from "next/cache";

import { actionError, safeAction } from "@/lib/api-error";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { latestNotifications, toNotificationView, unreadCount } from "@/lib/notifications";

function refresh() {
  revalidatePath("/dashboard", "layout");
}

export async function markNotificationRead(id: string) {
  return safeAction("markNotificationRead", async () => {
    const user = await requireUser();
    const updated = await prisma.notification.updateMany({ where: { id, userId: user.id, readAt: null }, data: { readAt: new Date() } });
    if (updated.count === 0) {
      const exists = await prisma.notification.count({ where: { id, userId: user.id } });
      if (!exists) return actionError("NOT_FOUND", "That notification no longer exists.");
    }
    refresh();
    return { ok: true as const };
  });
}

export async function markAllNotificationsRead() {
  return safeAction("markAllNotificationsRead", async () => {
    const user = await requireUser();
    const updated = await prisma.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } });
    refresh();
    return { ok: true as const, count: updated.count };
  });
}

export async function dismissNotification(id: string) {
  return safeAction("dismissNotification", async () => {
    const user = await requireUser();
    const updated = await prisma.notification.updateMany({ where: { id, userId: user.id }, data: { dismissedAt: new Date(), readAt: new Date() } });
    if (updated.count === 0) return actionError("NOT_FOUND", "That notification no longer exists.");
    refresh();
    return { ok: true as const };
  });
}

/** For the bell popover: latest 20 and the unread count. */
export async function fetchNotifications() {
  return safeAction("fetchNotifications", async () => {
    const user = await requireUser();
    const [rows, unread] = await Promise.all([latestNotifications(user.id, { take: 20 }), unreadCount(user.id)]);
    return { ok: true as const, notifications: rows.map(toNotificationView), unread };
  });
}

/** Dismiss a dashboard alert banner for this user (it stays gone until the alert changes, e.g. a new failure count). */
export async function dismissAlert(alertId: string) {
  return safeAction("dismissAlert", async () => {
    const user = await requireUser();
    const id = String(alertId).slice(0, 200);
    await prisma.dismissedAlert.upsert({ where: { userId_alertId: { userId: user.id, alertId: id } }, create: { userId: user.id, alertId: id }, update: {} });
    await prisma.notification.updateMany({ where: { userId: user.id, dedupeKey: `alert:${id}`, dismissedAt: null }, data: { dismissedAt: new Date(), readAt: new Date() } });
    refresh();
    return { ok: true as const };
  });
}
