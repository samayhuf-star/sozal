import "server-only";

import type { AccountHealth, SocialAccount } from "@prisma/client";

import { MOVED_TO_ANOTHER_BRAND, REMOVED_BY_YOU, syncedHealthDetail } from "@/lib/account-health";
import { prisma } from "@/lib/db";
import { notifyWorkspace } from "@/lib/notifications";
import { platformById, type PlatformId } from "@/lib/platforms";

export type RemoteAccountData = {
  platform: PlatformId;
  displayName: string;
  username: string;
  avatarUrl?: string | null;
  health: AccountHealth;
  healthDetail?: string | null;
  disconnectedAt: Date | null;
};

/**
 * Save what Post for Me reports for an account Sozal already has, and make sure `workspaceId` is the brand that owns it.
 * `rows` are every row with that Post for Me id. Returns null when there is none to update (the caller creates it).
 */
export async function placeExistingAccount(rows: SocialAccount[], workspaceId: string, data: RemoteAccountData): Promise<"updated" | "moved" | null> {
  const kept = rows.find((row) => row.workspaceId === workspaceId) ?? rows[0];
  if (!kept) return null;
  const fresh = { ...data, healthDetail: syncedHealthDetail(kept.healthDetail, data.health, data.healthDetail) };

  const moved = kept.workspaceId !== workspaceId && (await moveToBrand(kept, workspaceId, fresh));
  if (!moved) await prisma.socialAccount.updateMany({ where: { id: kept.id, workspaceId }, data: fresh });

  for (const extra of rows) {
    if (extra.id === kept.id || extra.healthDetail === MOVED_TO_ANOTHER_BRAND || extra.healthDetail === REMOVED_BY_YOU) continue;
    await prisma.socialAccount.update({
      where: { id: extra.id },
      data: { health: "DISCONNECTED", disconnectedAt: extra.disconnectedAt ?? new Date(), healthDetail: MOVED_TO_ANOTHER_BRAND },
    });
  }
  return moved ? "moved" : "updated";
}

/**
 * Give the account row to another brand. Its history and numbers go with it, but the old brand's unsent posts must not:
 * they are left on a disconnected copy of the account in the old brand, so they stop with a clear reason unless the account
 * comes back, and the old brand is told. False when another run moved the row first.
 */
async function moveToBrand(row: SocialAccount, workspaceId: string, data: RemoteAccountData) {
  const from = row.workspaceId;
  const waiting = await prisma.$transaction(async (tx) => {
    const claimed = await tx.socialAccount.updateMany({ where: { id: row.id, workspaceId: from }, data: { ...data, workspaceId } });
    if (claimed.count === 0) return null;

    const targets = await tx.postTarget.findMany({
      // A post being sent right now keeps its account, so its result can still be matched.
      where: { socialAccountId: row.id, status: { in: ["PENDING", "SCHEDULED", "FAILED"] }, post: { workspaceId: from, status: { not: "PUBLISHING" } } },
      select: { id: true, postId: true, post: { select: { status: true } } },
    });
    if (targets.length === 0) return 0;

    const left = { workspaceId: from, platform: row.platform, username: row.username, postformeAccountId: null, healthDetail: MOVED_TO_ANOTHER_BRAND };
    const copy =
      (await tx.socialAccount.findFirst({ where: left, select: { id: true } })) ??
      (await tx.socialAccount.create({
        data: { ...left, displayName: row.displayName, avatarUrl: row.avatarUrl, health: "DISCONNECTED", disconnectedAt: new Date() },
        select: { id: true },
      }));
    // A post can already point at the copy when the account has moved away before.
    const onCopy = await tx.postTarget.findMany({ where: { socialAccountId: copy.id, postId: { in: targets.map((target) => target.postId) } }, select: { postId: true } });
    const doubled = new Set(onCopy.map((target) => target.postId));
    await tx.postTarget.deleteMany({ where: { id: { in: targets.filter((target) => doubled.has(target.postId)).map((target) => target.id) } } });
    await tx.postTarget.updateMany({ where: { id: { in: targets.filter((target) => !doubled.has(target.postId)).map((target) => target.id) } }, data: { socialAccountId: copy.id } });
    return targets.filter((target) => target.post.status === "SCHEDULED" || target.post.status === "DRAFT").length;
  });
  if (waiting === null) return false;

  if (waiting > 0) {
    const network = platformById(row.platform)?.label ?? row.platform;
    await notifyWorkspace(from, {
      kind: "ACCOUNT_DISCONNECTED",
      severity: "error",
      title: `${network} ${row.displayName || row.username} moved to another brand`,
      body: `${waiting} upcoming post${waiting === 1 ? "" : "s"} in this brand still ${waiting === 1 ? "uses" : "use"} it and will not go out there. Pick another account or bring this one back.`,
      actionUrl: "/dashboard/calendar",
      actionLabel: "Review posts",
      dedupeKey: `account-moved:${row.id}:${from}:${workspaceId}`,
    });
  }
  return true;
}
