import "server-only";

import { hasRole, resolveWorkspace } from "@/lib/auth";
import { previewDisconnectedTargets } from "@/lib/account-replacement";
import { prisma } from "@/lib/db";
import { platformById } from "@/lib/platforms";
import { deleteMode, reconnectBlock } from "@/lib/post-queue";
import { canConfirmTarget } from "@/lib/publish-guard";

export const FAILED_WINDOW_DAYS = 7;
const DAY = 86_400_000;

export type FailedTargetView = {
  id: string;
  platform: string;
  platformLabel: string;
  account: string;
  status: string;
  health: string;
  error: string | null;
  /** Nobody can tell whether this account has the post: a person can check and confirm. */
  canConfirm: boolean;
};

export type FailedPostView = {
  id: string;
  workspaceId: string;
  brand: string;
  status: string;
  caption: string;
  scheduledAt: string | null;
  updatedAt: string;
  timezone: string;
  failureDismissedAt: string | null;
  failureReason: string | null;
  /** PARTIAL posts are already live on some accounts: they can't be edited or hard-deleted. */
  partial: boolean;
  canEdit: boolean;
  deleteMode: "delete" | "dismiss" | "blocked";
  retryBlocked: string | null;
  /** The last try, for "I checked, it is not there. Send it". */
  attemptAt: string | null;
  targets: FailedTargetView[];
};

export type FailedScope = {
  userId: string;
  /** Brands shown right now (one brand tab, or every brand on the All tab). */
  scopeIds: string[];
  editableIds: string[];
  showBrand: boolean;
};

/** Scope for the failed-posts banner/review: follows the current brand tab, including "All brands". */
export async function failedScope(userId: string): Promise<FailedScope> {
  const { memberships, scope, all } = await resolveWorkspace(userId);
  return {
    userId,
    scopeIds: scope.map((member) => member.workspaceId),
    editableIds: memberships.filter((member) => hasRole(member.role, "EDITOR")).map((member) => member.workspaceId),
    showBrand: all,
  };
}

/** Failed/partial posts from the last 7 days in the current scope. Dismissed ones only when asked. */
export async function listFailedPosts(scope: FailedScope, options: { includeDismissed?: boolean } = {}) {
  if (scope.scopeIds.length === 0) return { posts: [] as FailedPostView[], dismissedCount: 0, showBrand: scope.showBrand };
  const since = new Date(Date.now() - FAILED_WINDOW_DAYS * DAY);
  const base = { workspaceId: { in: scope.scopeIds }, status: { in: ["FAILED" as const, "PARTIAL" as const] }, updatedAt: { gte: since } };
  const [rows, dismissedCount] = await Promise.all([
    prisma.post.findMany({
      where: { ...base, ...(options.includeDismissed ? {} : { failureDismissedAt: null }) },
      include: {
        workspace: { select: { name: true } },
        targets: { include: { socialAccount: true }, orderBy: { id: "asc" } },
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
    }),
    prisma.post.count({ where: { ...base, failureDismissedAt: { not: null } } }),
  ]);
  // A failed target on a disconnected account row that has a live replacement in the same brand can be retried:
  // retry moves it to the live account (or drops it when that account already published this post).
  const retryable = new Map<string, boolean>();
  for (const post of rows) {
    const blocked = reconnectBlock(post.targets, (platform) => platformById(platform)?.label ?? platform);
    if (!blocked) continue;
    const resolutions = await previewDisconnectedTargets(post.id);
    const open = post.targets.filter((target) => target.status === "FAILED" || target.status === "PENDING");
    const covered =
      resolutions.length > 0 &&
      open.every((target) => resolutions.some((item) => item.targetId === target.id && item.replacementId));
    retryable.set(post.id, covered);
  }
  const posts = rows.map((post): FailedPostView => {
    const editable = scope.editableIds.includes(post.workspaceId);
    const blocked = reconnectBlock(post.targets, (platform) => platformById(platform)?.label ?? platform);
    return {
      id: post.id,
      workspaceId: post.workspaceId,
      brand: post.workspace.name,
      status: post.status,
      caption: (post.title || post.caption || "Untitled post").replace(/\s+/g, " ").trim().slice(0, 140),
      scheduledAt: post.scheduledAt?.toISOString() ?? null,
      updatedAt: post.updatedAt.toISOString(),
      timezone: post.timezone || "Asia/Dhaka",
      failureDismissedAt: post.failureDismissedAt?.toISOString() ?? null,
      failureReason: post.failureReason,
      partial: post.status === "PARTIAL",
      canEdit: editable,
      deleteMode: deleteMode(post),
      attemptAt: post.sendAttemptedAt?.toISOString() ?? null,
      retryBlocked: retryable.get(post.id) ? null : blocked,
      targets: post.targets.map((target) => ({
        id: target.id,
        platform: target.socialAccount.platform,
        platformLabel: platformById(target.socialAccount.platform)?.label ?? target.socialAccount.platform,
        account: target.socialAccount.displayName || (target.socialAccount.username.startsWith("@") ? target.socialAccount.username : `@${target.socialAccount.username}`),
        status: target.status,
        health: target.socialAccount.health,
        error: target.failureReason,
        canConfirm: canConfirmTarget(post, target),
      })),
    };
  });
  return { posts, dismissedCount, showBrand: scope.showBrand };
}

/** Where clause for the undismissed failures the banner counts (same as the banner query). */
export function undismissedFailedWhere(workspaceIds: string[]) {
  return {
    workspaceId: { in: workspaceIds },
    status: { in: ["FAILED" as const, "PARTIAL" as const] },
    updatedAt: { gte: new Date(Date.now() - FAILED_WINDOW_DAYS * DAY) },
    failureDismissedAt: null,
  };
}
