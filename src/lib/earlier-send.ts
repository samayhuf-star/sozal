import "server-only";

import type { Post, PostTarget, SocialAccount } from "@prisma/client";

import { chooseReplacement, isDisconnectedAccount } from "@/lib/account-replacement";
import { prisma } from "@/lib/db";
import { isReminderPlatform } from "@/lib/platforms";
import { postForMe } from "@/lib/postforme";
import type { RemotePost, RemoteResult } from "@/lib/postforme/types";

const MINUTE = 60_000;
/** Post for Me still working on a post after this long is treated as stuck. */
export const STILL_SENDING_MS = 24 * 60 * MINUTE;
const CLOCK_SLACK_MS = MINUTE;

export const CHECK_FAILED_REASON = "Sozal could not check whether an earlier try already went out, so it did not send this again. Press Retry in a few minutes.";
const STILL_SENDING_REASON = "An earlier try of this post is still being sent to another account. Press Retry when it has finished.";

export type SentPost = Post & { targets: (PostTarget & { socialAccount: SocialAccount })[] };

/** The audit entry for "I checked, it is not there. Send it". settleEarlierSend reads these back, so they are more than a log. */
export const CHECKED_SEND_ACTION = "post.checked_send";
/**
 * `at`: the time of this send, the same as Post.sendAttemptedAt. `earlierAt`: the try before it. `accounts`: the SocialAccount
 * ids that were confirmed. `stillHeld`: the ones that were held too and not confirmed. They stay held whatever the clocks say.
 */
export type CheckedSend = { at: string; earlierAt: string; accounts: string[]; names: string[]; stillHeld: string[] };

export type EarlierSend =
  /** Nobody can tell right now: do not send. */
  | { kind: "unknown"; reason: string }
  /** An earlier try is still on its way. The post waits for its result: do not send. */
  | { kind: "waiting" }
  /**
   * Accounts that already have the post are marked published. `held`: targets that may have it too, but nobody can tell.
   * The rest may be sent, with `sendAt` as the time of that try.
   */
  | { kind: "clear"; remoteId: string | null; errors: Map<string, string>; held: Set<string>; sendAt: Date };

function isStillSending(post: RemotePost, now: number) {
  return post.status !== "processed" && (!post.createdAt || now - post.createdAt.getTime() < STILL_SENDING_MS);
}

/**
 * Before a post is sent again, or after a send whose answer was lost: ask Post for Me what became of the earlier tries.
 * Every try carries the post's id as external id, so this finds them even when Sozal never got theirs.
 *
 * An account may be sent to again only when every try that could have reached it is there and says it failed. A try that
 * does not show up proves nothing, however old it is. The one exception is an account a person checked by hand
 * (sendCheckedTargets): the tries before that no longer hold it, once the send that followed shows up here.
 */
export async function settleEarlierSend(post: SentPost): Promise<EarlierSend> {
  const open = post.targets.filter((target) => target.status !== "PUBLISHED" && target.status !== "REMINDED" && !isReminderPlatform(target.socialAccount.platform));
  if (!post.sendAttemptedAt || open.length === 0) return { kind: "clear", remoteId: null, errors: new Map(), held: new Set(), sendAt: new Date() };

  let tries: { remote: RemotePost; results: RemoteResult[] }[];
  const now = Date.now();
  const checks = await checkedSends(post.id);
  // Every time the post was handed over that could still be unexplained. Sends to checked accounts only are known by their
  // accounts; any other could have been for all of them.
  const attempts = [...new Set([...checks.map((check) => check.earlierAt), post.sendAttemptedAt.getTime()])].map((at) => ({
    at,
    accounts: checks.find((check) => check.at === at)?.accounts ?? null,
  }));
  try {
    const adapter = postForMe();
    const remotes = await adapter.findPosts(post.id);
    tries = [];
    for (const remote of remotes) tries.push({ remote, results: await adapter.getPostResults(remote.id) });
  } catch (error) {
    console.error("[sozal] earlier send lookup", post.id, error instanceof Error ? error.message : error);
    return { kind: "unknown", reason: CHECK_FAILED_REASON };
  }

  // Newest first, so the last word on an account wins; a success anywhere beats everything.
  tries.sort((a, b) => (b.remote.createdAt?.getTime() ?? 0) - (a.remote.createdAt?.getTime() ?? 0));
  const { targetOf, couldBe } = await matchAccounts(post, open, tries.flatMap(({ remote, results }) => [...remote.accountIds, ...results.map((result) => result.accountId ?? "")]));

  const published = new Map<string, { remoteId: string; url: string | null }>();
  const errors = new Map<string, string>();
  for (const { remote, results } of tries) {
    for (const result of results) {
      const id = targetOf(result.accountId);
      if (!id) continue;
      if (result.status === "success" && !published.has(id)) published.set(id, { remoteId: remote.id, url: result.platformUrl ?? null });
      if (result.status === "failed" && !errors.has(id)) errors.set(id, result.error ?? "");
    }
  }
  for (const [id, { url }] of published) {
    await prisma.postTarget.update({ where: { id }, data: { status: "PUBLISHED", failureReason: null, ...(url ? { platformUrl: url } : {}) } });
  }

  /** The handover a remote post came from: the last one before it was made. Null when that cannot be told. */
  const handovers = [...new Set([...attempts, ...checks].map(({ at }) => at))].sort((a, b) => b - a);
  const handoverOf = (remote: RemotePost) => handovers.find((at) => remote.createdAt && remote.createdAt.getTime() >= at - CLOCK_SLACK_MS) ?? null;
  /** A person checked this account after that try, and the send that followed is known here. So only that send counts now. */
  const checkedSince = (targetId: string, tryAt: number | null) => {
    const account = open.find((target) => target.id === targetId)?.socialAccountId ?? "";
    return checks.some(
      (check) =>
        tryAt !== null && check.at > tryAt && check.accounts.includes(account) &&
        tries.some(({ remote }) => handoverOf(remote) === check.at && remote.accountIds.some((id) => targetOf(id) === targetId)),
    );
  };
  const tryTime = (remote: RemotePost) => handoverOf(remote) ?? remote.createdAt?.getTime() ?? null;

  // Late enough that no earlier try can pass for the next one, however quickly the two follow each other.
  const newest = Math.max(0, ...tries.map(({ remote }) => remote.createdAt?.getTime() ?? 0));
  const sendAt = new Date(Math.max(now, newest + CLOCK_SLACK_MS + 1));

  const held = new Set<string>();
  for (const { remote, results } of tries) {
    const answered = new Set(results.filter((result) => result.status !== "pending").map((result) => targetOf(result.accountId)));
    // A try that does not say which accounts it was for could have been for any of them.
    const sentTo = remote.accountIds.length > 0 ? remote.accountIds.map(targetOf) : open.map((target) => target.id);
    const sending = sentTo.filter((id): id is string => id !== null && !published.has(id) && !answered.has(id));
    if (sending.length === 0) continue;
    if (!isStillSending(remote, now)) {
      for (const id of sending) if (!checkedSince(id, tryTime(remote))) held.add(id);
      continue;
    }
    // One post can follow one remote post at a time, so nothing else is sent until this one is done.
    const rest = open.map((target) => target.id).filter((id) => !published.has(id) && !sending.includes(id));
    await prisma.postTarget.updateMany({ where: { id: { in: rest }, status: { not: "FAILED" } }, data: { status: "FAILED", failureReason: STILL_SENDING_REASON } });
    await prisma.postTarget.updateMany({ where: { id: { in: sending } }, data: { status: "PUBLISHING", failureReason: null } });
    await prisma.post.update({ where: { id: post.id }, data: { postformePostId: remote.id, status: "PUBLISHING", jobId: null, failureReason: null } });
    return { kind: "waiting" };
  }
  // An account that got the post, or may have, and cannot be matched to any target could be one of them under a new name.
  for (const { remote, results } of tries) {
    const named = [...new Set([...remote.accountIds, ...results.map((result) => result.accountId ?? "")])];
    const here = new Set(named.map(targetOf));
    for (const id of named) {
      if (results.some((result) => result.accountId === id && result.status === "failed")) continue;
      for (const targetId of couldBe(id)) if (!here.has(targetId) && !published.has(targetId) && !checkedSince(targetId, tryTime(remote))) held.add(targetId);
    }
  }
  for (const { at, accounts } of attempts) {
    if (tries.some(({ remote }) => handoverOf(remote) === at)) continue;
    for (const target of open) {
      if (published.has(target.id) || (accounts && !accounts.includes(target.socialAccountId)) || checkedSince(target.id, at)) continue;
      held.add(target.id);
    }
  }
  for (const { at, stillHeld } of checks) {
    for (const target of open) if (stillHeld.includes(target.socialAccountId) && !published.has(target.id) && !checkedSince(target.id, at)) held.add(target.id);
  }
  if (held.size > 0) console.error("[sozal] not sent again: nobody can tell whether it is live", post.id, [...held]);
  return { kind: "clear", remoteId: [...published.values()][0]?.remoteId ?? null, errors, held, sendAt };
}

async function checkedSends(postId: string) {
  const rows = await prisma.auditLog.findMany({ where: { entityType: "post", entityId: postId, action: CHECKED_SEND_ACTION } });
  return rows.map((row) => {
    const { at, earlierAt, accounts, stillHeld } = row.metadata as unknown as CheckedSend;
    return { at: Date.parse(at), earlierAt: Date.parse(earlierAt), accounts, stillHeld };
  });
}

/** From a Post for Me account id to this post's target, also when the account was connected again under a new id since. */
async function matchAccounts(post: SentPost, open: SentPost["targets"], remoteIds: string[]) {
  const byRemoteId = new Map(open.map((target) => [target.socialAccount.postformeAccountId ?? "", target.id]));
  byRemoteId.delete("");
  const maybe = new Map<string, string[]>();
  const unmatched = [...new Set(remoteIds)].filter((id) => id && !post.targets.some((target) => target.socialAccount.postformeAccountId === id));
  if (unmatched.length > 0) {
    const accounts = await prisma.socialAccount.findMany({ where: { workspaceId: post.workspaceId } });
    for (const old of accounts.filter((account) => unmatched.includes(account.postformeAccountId ?? ""))) {
      const now = open.find((target) => target.socialAccountId === chooseReplacement(old, accounts)?.id);
      if (now) byRemoteId.set(old.postformeAccountId!, now.id);
    }
    for (const id of unmatched) {
      if (byRemoteId.has(id)) continue;
      const old = accounts.find((account) => account.postformeAccountId === id);
      if (old && !isDisconnectedAccount(old)) continue; // Still connected, so it is simply another account.
      maybe.set(id, open.filter((target) => !old || target.socialAccount.platform === old.platform).map((target) => target.id));
    }
  }
  return {
    targetOf: (remoteId: string | null | undefined) => byRemoteId.get(remoteId ?? "") ?? null,
    couldBe: (remoteId: string) => maybe.get(remoteId) ?? [],
  };
}

/** True when Post for Me clearly turned the post down, so nothing was created. A timeout, a dropped connection or a 5xx proves nothing. */
export function wasRefused(error: unknown) {
  const status = (error as { status?: number } | null)?.status ?? 0;
  if (status >= 400 && status < 500 && status !== 408) return true;
  return error instanceof Error && error.message === "POSTFORME_API_KEY is not set.";
}
