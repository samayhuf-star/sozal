/** Pure decision logic for targets stuck SCHEDULED after their post was due (no server-only import: unit tested). */

/** Past-due SCHEDULED targets older than this with no result from Post for Me are failed, not left hanging. */
export const STUCK_GRACE_MS = 15 * 60_000;
export const STUCK_PENDING_GIVE_UP_MS = 24 * 60 * 60_000;

export type StuckTarget = { id: string; accountId: string | null };
export type StuckVerdict = { kind: "result"; result: RemoteResultLike } | { kind: "fail"; reason: string } | { kind: "wait" };
export type RemoteResultLike = { accountId?: string | null; status: "success" | "failed" | "pending"; error?: string | null; platformUrl?: string | null };

/** Decide what to do with one stuck target given Post for Me's results for its post. Pure, unit tested. */
export function judgeStuckTarget(
  target: StuckTarget,
  results: RemoteResultLike[] | null,
  ctx: { dueForMs: number; hasRemoteId: boolean; postStatus: string },
): StuckVerdict {
  if (!ctx.hasRemoteId) {
    // A post still waiting for its turn is handled by sweepDuePosts. Anything else was finalised without this account being sent.
    if (ctx.postStatus === "SCHEDULED" || ctx.postStatus === "PUBLISHING" || ctx.postStatus === "DRAFT") return { kind: "wait" };
    return { kind: "fail", reason: "This account was never handed to Post for Me. Retry the post to send it." };
  }
  if (results === null) return { kind: "wait" }; // Post for Me could not be reached: judge nothing.
  const hit = target.accountId ? results.find((result) => result.accountId === target.accountId) : undefined;
  if (hit && hit.status !== "pending") return { kind: "result", result: hit };
  if (hit && ctx.dueForMs < STUCK_PENDING_GIVE_UP_MS) return { kind: "wait" };
  if (hit) return { kind: "fail", reason: "Post for Me was still processing this post 24 hours after it was due, so it may have been posted. Check the network first." };
  if (results.length > 0 || ctx.dueForMs >= STUCK_PENDING_GIVE_UP_MS) {
    return { kind: "fail", reason: "Post for Me returned no result for this account, so it may have been posted. Check the network first." };
  }
  return { kind: "wait" };
}

