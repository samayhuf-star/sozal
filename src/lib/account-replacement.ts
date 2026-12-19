import "server-only";

import { prisma } from "@/lib/db";

/**
 * A social account that was disconnected and later connected again (or replaced) often comes back as a
 * NEW SocialAccount row with a new Post for Me id, while old posts keep pointing at the old,
 * disconnected row. Those posts then fail with "No connected accounts are left on this post."
 * even though the same network/account is connected again.
 *
 * These helpers find the live replacement for a disconnected account and move not-yet-published
 * targets onto it. A target is never moved onto an account the same post already targets, so a
 * post is never sent twice to the same account.
 */

type AccountLike = {
  id: string;
  workspaceId: string;
  platform: string;
  username: string;
  displayName: string;
  health: string;
  disconnectedAt: Date | null;
  postformeAccountId: string | null;
};

const accountSelect = {
  id: true,
  workspaceId: true,
  platform: true,
  username: true,
  displayName: true,
  health: true,
  disconnectedAt: true,
  postformeAccountId: true,
} as const;

function norm(value: string | null | undefined) {
  return (value ?? "").trim().replace(/^@/, "").toLowerCase();
}

export function isDisconnectedAccount(account: { health: string; disconnectedAt: Date | null }) {
  return account.health === "DISCONNECTED" || account.disconnectedAt !== null;
}

function isLiveAccount(account: AccountLike) {
  return !isDisconnectedAccount(account) && Boolean(account.postformeAccountId);
}

/** Pure: choose the live replacement among a workspace's accounts, or null when there is none or it is ambiguous. */
export function chooseReplacement<T extends AccountLike>(disconnected: AccountLike, workspaceAccounts: T[]): T | null {
  const live = workspaceAccounts.filter(
    (candidate) =>
      candidate.id !== disconnected.id &&
      candidate.workspaceId === disconnected.workspaceId &&
      candidate.platform === disconnected.platform &&
      isLiveAccount(candidate),
  );
  if (live.length === 0) return null;
  const sameName = live.filter(
    (candidate) =>
      (norm(disconnected.username) && (norm(candidate.username) === norm(disconnected.username) || norm(candidate.displayName) === norm(disconnected.username))) ||
      (norm(disconnected.displayName) && (norm(candidate.displayName) === norm(disconnected.displayName) || norm(candidate.username) === norm(disconnected.displayName))),
  );
  if (sameName.length === 1) return sameName[0];
  if (sameName.length > 1) return null;
  // No name match: only safe when the workspace has exactly one live account on that network.
  return live.length === 1 ? live[0] : null;
}

async function replacementsFor(accounts: AccountLike[]) {
  const disconnected = accounts.filter(isDisconnectedAccount);
  const map = new Map<string, AccountLike>();
  if (disconnected.length === 0) return map;
  const workspaceIds = [...new Set(disconnected.map((account) => account.workspaceId))];
  const all = await prisma.socialAccount.findMany({ where: { workspaceId: { in: workspaceIds } }, select: accountSelect });
  for (const account of disconnected) {
    const replacement = chooseReplacement(account, all);
    if (replacement) map.set(account.id, replacement);
  }
  return map;
}

export type TargetResolution = {
  targetId: string;
  /** Live account this disconnected target can move to. */
  replacementId: string | null;
  /** The post already has a target on the replacement account. */
  replacementOnPost: boolean;
  /** That existing target on the replacement account is already published. */
  replacementPublished: boolean;
};

/** Read-only: for each not-yet-published target on a disconnected account, is there a live replacement? */
export async function previewDisconnectedTargets(postId: string): Promise<TargetResolution[]> {
  const targets = await prisma.postTarget.findMany({ where: { postId }, include: { socialAccount: { select: accountSelect } } });
  const replacements = await replacementsFor(targets.map((target) => target.socialAccount));
  const out: TargetResolution[] = [];
  for (const target of targets) {
    if (target.status === "PUBLISHED" || target.status === "REMINDED") continue;
    if (!isDisconnectedAccount(target.socialAccount)) continue;
    const replacement = replacements.get(target.socialAccountId) ?? null;
    const existing = replacement ? targets.find((other) => other.socialAccountId === replacement.id) : undefined;
    out.push({
      targetId: target.id,
      replacementId: replacement?.id ?? null,
      replacementOnPost: Boolean(existing),
      replacementPublished: existing?.status === "PUBLISHED",
    });
  }
  return out;
}

/**
 * Move not-yet-published targets of this post that point at a disconnected account onto its live
 * replacement. When the post already targets the replacement, the stale duplicate target is removed
 * instead (never send twice to the same account). Returns how many targets changed.
 */
export async function resolveDisconnectedTargets(postId: string) {
  const plan = await previewDisconnectedTargets(postId);
  let moved = 0;
  let removed = 0;
  for (const item of plan) {
    if (!item.replacementId) continue;
    if (item.replacementOnPost) {
      await prisma.postTarget.delete({ where: { id: item.targetId } });
      removed += 1;
    } else {
      await prisma.postTarget.update({ where: { id: item.targetId }, data: { socialAccountId: item.replacementId } });
      moved += 1;
    }
  }
  if (removed > 0) await rollUpAfterCleanup(postId);
  return { moved, removed };
}

/** After removing duplicate targets, a post whose remaining targets are all done is PUBLISHED. */
async function rollUpAfterCleanup(postId: string) {
  const post = await prisma.post.findUnique({ where: { id: postId }, select: { status: true } });
  if (!post || (post.status !== "FAILED" && post.status !== "PARTIAL")) return;
  const targets = await prisma.postTarget.findMany({ where: { postId } });
  if (targets.length === 0) return;
  if (targets.some((target) => target.status === "PUBLISHING")) return;
  const failed = targets.filter((target) => target.status === "FAILED");
  const done = targets.filter((target) => target.status === "PUBLISHED" || target.status === "REMINDED");
  if (failed.length === 0 && done.length === targets.length) {
    await prisma.post.update({ where: { id: postId }, data: { status: "PUBLISHED", failureReason: null } });
  }
}

/**
 * Account sync: when a workspace has a live account that replaces a disconnected duplicate, move
 * targets of upcoming SCHEDULED / DRAFT posts from the old row to the live one (or drop the stale
 * duplicate when the post already targets the live account). History is left alone.
 */
export async function remapUpcomingTargetsFromDisconnected(workspaceId?: string) {
  const stale = await prisma.postTarget.findMany({
    where: {
      post: { status: { in: ["SCHEDULED", "DRAFT"] }, ...(workspaceId ? { workspaceId } : {}) },
      socialAccount: { OR: [{ disconnectedAt: { not: null } }, { health: "DISCONNECTED" }] },
    },
    include: { socialAccount: { select: accountSelect }, post: { select: { id: true, targets: { select: { socialAccountId: true } } } } },
  });
  if (stale.length === 0) return 0;
  const replacements = await replacementsFor(stale.map((target) => target.socialAccount));
  let changed = 0;
  for (const target of stale) {
    const replacement = replacements.get(target.socialAccountId);
    if (!replacement) continue;
    try {
      if (target.post.targets.some((other) => other.socialAccountId === replacement.id)) {
        await prisma.postTarget.delete({ where: { id: target.id } });
      } else {
        await prisma.postTarget.update({ where: { id: target.id }, data: { socialAccountId: replacement.id } });
      }
      changed += 1;
    } catch (error) {
      console.error("[sozal] remap upcoming target", target.id, error instanceof Error ? error.message : error);
    }
  }
  if (changed > 0) console.warn("[sozal] remapped upcoming targets from disconnected duplicate accounts:", changed);
  return changed;
}
