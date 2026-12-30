/** Pure checks made just before a post is handed over (no server-only import: unit tested). */
import type { AccountHealth } from "@prisma/client";

import { currentProblem } from "@/lib/account-health";

export const OTHER_BRAND_REASON = "This account belongs to another brand now, so the post was not sent there. Pick one of this brand's accounts.";

/** True when the target's account is not one of the post's own brand: accounts can move to another brand after a post was scheduled. */
export function isOtherBrandTarget(post: { workspaceId: string }, target: { socialAccount: { workspaceId: string } }) {
  return target.socialAccount.workspaceId !== post.workspaceId;
}

/** Nobody can tell whether an earlier try of the post is live. It stays held until a person has looked: a second post is worse than a late one. */
export const NOT_CONFIRMED_REASON = "Sozal could not confirm whether this was already posted, so it will not send it again. Check the network first.";

/**
 * How long an account's posts are held after a network refused its login. Then one post tries again: a refusal can be a
 * one-off, and a locked account can be unlocked without Sozal hearing about it.
 */
export const HOLD_MS = 24 * 60 * 60_000;

/** Starts every held target's reason, so releasing can tell held targets from ones that really failed. */
export const HELD_PREFIX = "Held: ";

export function isHeldReason(reason: string | null | undefined) {
  return (reason ?? "").startsWith(HELD_PREFIX);
}

/** Why this account's posts are held right now, or null when they may go out. */
export function holdReason(account: { health: AccountHealth; loginFailedAt: Date | null; loginFailedReason: string | null }, now = Date.now()): string | null {
  if (!account.loginFailedAt || now - account.loginFailedAt.getTime() >= HOLD_MS) return null;
  const problem = currentProblem(account);
  if (!problem) return null;
  return problem === "locked"
    ? `${HELD_PREFIX}the network locked this account. Log in there and unlock it, then press Retry.`
    : `${HELD_PREFIX}this account's login no longer works. Reconnect it within a day and the post goes out by itself; later, press Retry.`;
}
