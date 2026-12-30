import "server-only";

import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { CHECKED_SEND_ACTION, settleEarlierSend, type CheckedSend, type SentPost } from "@/lib/earlier-send";
import { platformById } from "@/lib/platforms";
import { holdReason, isOtherBrandTarget, isUnconfirmedReason } from "@/lib/publish-guard";
import { finalizePostStatus, handOver } from "@/lib/publishing";
import { GATE_FAILURE_REASON } from "@/lib/youtube/approval";
import { isPostYoutubeApproved } from "@/lib/youtube/gate";

/** A try this recent may still turn up on the network, so nobody can have checked yet. */
const TOO_SOON_MS = 3 * 60_000;

type Target = SentPost["targets"][number];

export const accountLabel = (account: { platform: string; displayName: string; username: string }) =>
  `${platformById(account.platform)?.label ?? account.platform} ${account.displayName || `@${account.username.replace(/^@/, "")}`}`;

/** Why this account may not be sent to on a person's word, or null when it may. */
function refusal(post: SentPost, target: Target | undefined) {
  if (!target) return "One of the accounts is no longer on this post.";
  const name = accountLabel(target.socialAccount);
  if (target.status === "PUBLISHED") return `${name} already has this post.`;
  if (target.status !== "FAILED" || !isUnconfirmedReason(target.failureReason)) return `${name} is not waiting for a check. Use Retry instead.`;
  if (isOtherBrandTarget(post, target)) return `${name} belongs to another brand now.`;
  if (target.socialAccount.health === "DISCONNECTED" || target.socialAccount.disconnectedAt || !target.socialAccount.postformeAccountId) return `${name} is not connected. Reconnect it first.`;
  if (holdReason(target.socialAccount)) return `${name} needs a new login. Reconnect it first.`;
  return null;
}

/**
 * "I checked, it is not there. Send it": a person looked at the network and confirms that these held accounts do not have
 * the post. Sends to those accounts only. The others keep their state. Retry and the automatic recovery never come here.
 *
 * `attemptAt` is the try the person was looking at (Post.sendAttemptedAt). One confirmation is good for one send: a second
 * press, or a page opened before, no longer matches.
 */
export async function sendCheckedTargets(input: { postId: string; targetIds: string[]; attemptAt: string; actorId: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const no = (error: string) => ({ ok: false as const, error });
  const include = { media: { include: { mediaAsset: true }, orderBy: { sortOrder: "asc" as const } }, targets: { include: { socialAccount: true } } };
  const targetIds = [...new Set(input.targetIds)];
  if (targetIds.length === 0) return no("Pick the accounts you checked.");

  const before = await prisma.post.findUnique({ where: { id: input.postId } });
  const earlierAt = before?.sendAttemptedAt;
  if (!before || !earlierAt || earlierAt.toISOString() !== input.attemptAt) return no("This post changed since you opened the page. Reload it and check again.");
  if (Date.now() - earlierAt.getTime() < TOO_SOON_MS) return no("This was tried less than 3 minutes ago and may still turn up. Check the network again in a few minutes.");

  // Only one press, tab, Retry or job gets the post.
  const claimed = await prisma.post.updateMany({
    where: { id: before.id, status: { in: ["FAILED", "PARTIAL"] }, sendAttemptedAt: earlierAt },
    data: { status: "PUBLISHING", postformePostId: null, failureReason: null, dismissedAt: null },
  });
  if (claimed.count === 0) return no("This post is being sent right now. Check back in a minute.");

  let sending = false;
  let found: string | null = null;
  try {
    // Everything is checked on what is true now, not on what the page showed.
    const load = () => prisma.post.findUniqueOrThrow({ where: { id: before.id }, include });
    const pick = (post: SentPost) => targetIds.map((id) => post.targets.find((target) => target.id === id));
    let post = await load();
    let problem = pick(post).map((target) => refusal(post, target)).find(Boolean);
    if (problem) return no(problem);

    const earlier = await settleEarlierSend(post);
    if (earlier.kind === "waiting") {
      sending = true;
      return no("An earlier try is still being sent. Check back in a few minutes.");
    }
    if (earlier.kind === "clear") found = earlier.remoteId;
    if (earlier.kind === "unknown") return no("Sozal could not reach Post for Me to check first, so nothing was sent. Try again in a few minutes.");
    post = await load();
    problem = pick(post).map((target) => refusal(post, target) ?? (earlier.held.has(target!.id) ? null : `${accountLabel(target!.socialAccount)} clearly failed the last time. Use Retry instead.`)).find(Boolean);
    if (problem) return no(problem);
    const targets = post.targets.filter((target) => targetIds.includes(target.id));
    if (targets.some((target) => target.socialAccount.platform === "YOUTUBE") && !(await isPostYoutubeApproved(post.id))) return no(GATE_FAILURE_REASON);

    // Written before the send: from here on the tries before it no longer count for these accounts, and still do for the others.
    const at = earlier.sendAt;
    const metadata: CheckedSend = {
      at: at.toISOString(),
      earlierAt: earlierAt.toISOString(),
      accounts: targets.map((target) => target.socialAccountId),
      names: targets.map((target) => accountLabel(target.socialAccount)),
      stillHeld: post.targets.filter((target) => earlier.held.has(target.id) && !targetIds.includes(target.id)).map((target) => target.socialAccountId),
    };
    await audit({ actorId: input.actorId, action: CHECKED_SEND_ACTION, entityType: "post", entityId: post.id, metadata });
    sending = true;
    await handOver(post, targets, at);

    const failed = pick(await load()).find((target) => target?.status === "FAILED");
    return failed ? no(`${accountLabel(failed.socialAccount)}: ${failed.failureReason ?? "It was not sent."}`) : { ok: true };
  } finally {
    // Nothing was sent: put the post back as it was, without a new failure notice.
    if (!sending) {
      const { status, failureReason, dismissedAt } = before;
      await prisma.post.update({ where: { id: before.id }, data: { status, failureReason, dismissedAt, postformePostId: found ?? before.postformePostId } });
      // The check found an account that has the post after all.
      if (found) await finalizePostStatus(before.id, found);
    }
  }
}
