import "server-only";

import type { NotificationSeverity } from "@prisma/client";

import { prisma } from "@/lib/db";

export const NOTIFICATION_KINDS = [
  "POST_PUBLISHED",
  "POST_FAILED",
  "TOKEN_EXPIRED",
  "ACCOUNT_DISCONNECTED",
  "SYNC_DONE",
  "SYNC_FAILED",
  "JOB_FAILED",
  "QUOTA",
  "APPROVAL_DUE",
  "INFO",
] as const;

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export interface NotificationInput {
  kind: NotificationKind;
  severity?: NotificationSeverity;
  title: string;
  body?: string | null;
  actionUrl?: string | null;
  actionLabel?: string | null;
  /** Same key for the same user is not repeated within 24 hours. */
  dedupeKey?: string | null;
  workspaceId?: string | null;
}

const DEDUPE_WINDOW_MS = 24 * 60 * 60 * 1000;

async function alreadySent(userId: string, dedupeKey: string | null | undefined) {
  if (!dedupeKey) return false;
  const hit = await prisma.notification.findFirst({
    where: { userId, dedupeKey, createdAt: { gte: new Date(Date.now() - DEDUPE_WINDOW_MS) } },
    select: { id: true },
  });
  return Boolean(hit);
}

/** Notify one user. Never throws: a failed notification must not break the work that caused it. */
export async function notifyUser(userId: string, input: NotificationInput) {
  try {
    if (await alreadySent(userId, input.dedupeKey)) return null;
    return await prisma.notification.create({
      data: {
        userId,
        workspaceId: input.workspaceId ?? null,
        kind: input.kind,
        severity: input.severity ?? "info",
        title: input.title.slice(0, 200),
        body: input.body?.slice(0, 1000) ?? null,
        actionUrl: input.actionUrl ?? null,
        actionLabel: input.actionLabel ?? null,
        dedupeKey: input.dedupeKey ?? null,
      },
    });
  } catch (error) {
    console.error("[sozal] notify user failed", error instanceof Error ? error.message : error);
    return null;
  }
}

/** Fan a notification out to every member of a brand (deduped per user by dedupeKey within 24h). */
export async function notifyWorkspace(workspaceId: string, input: Omit<NotificationInput, "workspaceId">) {
  try {
    const members = await prisma.workspaceMember.findMany({ where: { workspaceId }, select: { userId: true } });
    let sent = 0;
    for (const member of members) {
      const row = await notifyUser(member.userId, { ...input, workspaceId });
      if (row) sent += 1;
    }
    return sent;
  } catch (error) {
    console.error("[sozal] notify workspace failed", error instanceof Error ? error.message : error);
    return 0;
  }
}

/** Notify every platform admin (users with platformRole ADMIN). Used for system-wide job failures. */
export async function notifyAdmins(input: NotificationInput) {
  try {
    const admins = await prisma.user.findMany({ where: { platformRole: "ADMIN", suspendedAt: null }, select: { id: true } });
    for (const admin of admins) await notifyUser(admin.id, input);
  } catch (error) {
    console.error("[sozal] notify admins failed", error instanceof Error ? error.message : error);
  }
}

export async function unreadCount(userId: string) {
  return prisma.notification.count({ where: { userId, readAt: null, dismissedAt: null } });
}

export async function latestNotifications(userId: string, options?: { take?: number; unreadOnly?: boolean; workspaceIds?: string[] }) {
  return prisma.notification.findMany({
    where: {
      userId,
      dismissedAt: null,
      ...(options?.unreadOnly ? { readAt: null } : {}),
      ...(options?.workspaceIds ? { OR: [{ workspaceId: null }, { workspaceId: { in: options.workspaceIds } }] } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: options?.take ?? 20,
    include: { workspace: { select: { name: true } } },
  });
}

export type NotificationView = {
  id: string;
  kind: string;
  severity: NotificationSeverity;
  title: string;
  body: string | null;
  actionUrl: string | null;
  actionLabel: string | null;
  brand: string | null;
  read: boolean;
  createdAt: string;
};

export function toNotificationView(row: Awaited<ReturnType<typeof latestNotifications>>[number]): NotificationView {
  return {
    id: row.id,
    kind: row.kind,
    severity: row.severity,
    title: row.title,
    body: row.body,
    actionUrl: row.actionUrl,
    actionLabel: row.actionLabel,
    brand: row.workspace?.name ?? null,
    read: Boolean(row.readAt),
    createdAt: row.createdAt.toISOString(),
  };
}
