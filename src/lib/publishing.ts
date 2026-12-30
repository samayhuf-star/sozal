import "server-only";

import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { accountProblem } from "@/lib/account-health";
import { loginWorksAgain, recordRefusedLogin, releaseHeldPosts } from "@/lib/account-login";
import { resolveDisconnectedTargets } from "@/lib/account-replacement";
import { settleEarlierSend, STILL_SENDING_MS, wasRefused } from "@/lib/earlier-send";
import { cancelPublish, enqueuePublish } from "@/lib/jobs/queue";
import { notifyWorkspace } from "@/lib/notifications";
import { isReminderPlatform } from "@/lib/platforms";
import { sameStoredPost } from "@/lib/post-match";
import { postForMe } from "@/lib/postforme";
import { holdReason, isHeldReason, isOtherBrandTarget, NOT_CONFIRMED_REASON, OTHER_BRAND_REASON } from "@/lib/publish-guard";
import { GENERIC_FAILURE } from "@/lib/postforme/error-text";
import { judgeStuckTarget, STUCK_GRACE_MS, type RemoteResultLike } from "@/lib/stuck-targets";
import { sendDueReminders } from "@/lib/reminders";
import { GATE_FAILURE_REASON, partitionForGate } from "@/lib/youtube/approval";
import { isPostYoutubeApproved, youtubeUploadExtras } from "@/lib/youtube/gate";
import { publishOverrides } from "@/lib/social-copy/platform";

export async function schedulePostJob(postId: string, when: Date) {
  const post = await prisma.post.findUnique({ where: { id: postId } });
  if (!post) return;
  await cancelPublish(post.jobId);
  const jobId = await enqueuePublish(postId, when);
  await prisma.post.update({ where: { id: postId }, data: { jobId } });
}

/** A post may go out this long before its scheduled time (clock drift, job polling). */
export const EARLY_PUBLISH_TOLERANCE_MS = 2 * 60_000;

/** `tryHeldAccounts`: a person pressed Retry, so try accounts whose login was refused lately too. */
export async function publishPost(postId: string, options?: { tryHeldAccounts?: boolean }) {
  // Claim only posts that have not already been handed to Post for Me. Returning
  // status to SCHEDULED after createPost used to let the 8s due-post sweep and
  // the immediate job both create more remote posts from one Publish click.
  //
  // Never hand a post over before its scheduled time. Post for Me publishes the
  // moment it receives a post (we send no scheduled_at), so a caller that reached
  // this early would put the post live days ahead of its date. Posts meant to go
  // out now (Publish now, Retry) set scheduledAt to the current time first. A post
  // skipped here is still picked up by its job or the due-post sweep on time.
  const claimed = await prisma.post.updateMany({
    where: {
      id: postId,
      postformePostId: null,
      // A dismissed post must never go out until someone approves or retries it (which clears dismissedAt).
      dismissedAt: null,
      status: { in: ["SCHEDULED", "FAILED", "PARTIAL"] },
      OR: [{ scheduledAt: null }, { scheduledAt: { lte: new Date(Date.now() + EARLY_PUBLISH_TOLERANCE_MS) } }],
    },
    data: { status: "PUBLISHING", failureReason: null },
  });
  if (claimed.count === 0) {
    const waiting = await prisma.post.findUnique({ where: { id: postId }, select: { status: true, scheduledAt: true, postformePostId: true } });
    if (waiting && !waiting.postformePostId && waiting.scheduledAt && waiting.scheduledAt.getTime() > Date.now() + EARLY_PUBLISH_TOLERANCE_MS) {
      console.warn("[sozal] publish held: post is not due yet", postId, waiting.scheduledAt.toISOString());
    }
    return false;
  }

  const post = await prisma.post.findUnique({ where: { id: postId }, include: withDetails });
  if (!post) return false;
  if (post.postformePostId) return false;

  // Sent before: find out what became of that first. This runs before anything can change the post's accounts.
  const earlier = await settleEarlierSend(post);
  if (earlier.kind === "waiting") return true;
  if (earlier.kind === "unknown") {
    await failUnsent(post.targets, earlier.reason);
    await finalizePostStatus(postId, null);
    return true;
  }
  if (earlier.remoteId) Object.assign(post, await prisma.post.findUnique({ where: { id: postId }, include: withDetails }));

  // Targets left on a disconnected account row whose network was connected again (new account row)
  // move to that live account first, so they publish instead of failing with
  // "No connected accounts are left on this post." Duplicates of an account already on the post are dropped.
  const resolved = await resolveDisconnectedTargets(postId);
  if (resolved.moved > 0 || resolved.removed > 0) {
    const fresh = await prisma.post.findUnique({
      where: { id: postId },
      include: withDetails,
    });
    if (!fresh) return false;
    Object.assign(post, fresh);
    if (resolved.removed > 0 && fresh.status === "PUBLISHED") return true;
  }

  // Never post one brand's content on another brand's page. Applies to reminders too, so it runs before them.
  const foreign = post.targets.filter((target) => target.status !== "PUBLISHED" && target.status !== "REMINDED" && isOtherBrandTarget(post, target));
  if (foreign.length > 0) {
    await prisma.postTarget.updateMany({ where: { id: { in: foreign.map((target) => target.id) } }, data: { status: "FAILED", failureReason: OTHER_BRAND_REASON } });
    console.error("[sozal] target blocked: the account belongs to another brand", { postId, accounts: foreign.map((target) => target.socialAccountId) });
  }

  // Networks with no posting API (Quora) never go to Post for Me: their author gets an
  // email with the text instead, and the target waits as REMINDED until marked posted.
  await sendDueReminders(postId);

  let apiTargets = post.targets.filter(
    (target) => !isReminderPlatform(target.socialAccount.platform) && target.status !== "PUBLISHED" && !isOtherBrandTarget(post, target),
  );

  // An earlier try may already be live on these accounts. Retry does not get around this.
  if (earlier.held.size > 0) {
    // A held target that was dropped as a duplicate leaves its account to another target, so then none is safe.
    const known = [...earlier.held].every((id) => post.targets.some((target) => target.id === id));
    const unsafe = apiTargets.filter((target) => !known || earlier.held.has(target.id));
    await failUnsent(unsafe, NOT_CONFIRMED_REASON);
    apiTargets = apiTargets.filter((target) => !unsafe.includes(target));
  }

  // Samay Approval Gate: a YouTube target goes out only when its video is APPROVED on the YouTube Schedule page.
  // Held targets are marked failed with the reason (visible in the failed-posts review); Retry sends them once approved.
  // Targets on other networks are never held.
  const youtubeTargets = apiTargets.filter((target) => target.socialAccount.platform === "YOUTUBE");
  if (youtubeTargets.length > 0) {
    const approved = await isPostYoutubeApproved(postId);
    const { held } = partitionForGate(apiTargets.map((target) => ({ id: target.id, platform: target.socialAccount.platform })), approved);
    if (held.length > 0) {
      const heldIds = new Set(held.map((target) => target.id));
      await prisma.postTarget.updateMany({ where: { id: { in: [...heldIds] } }, data: { status: "FAILED", failureReason: GATE_FAILURE_REASON } });
      console.warn("[sozal] youtube target held: not approved by Samay", postId);
      apiTargets = apiTargets.filter((target) => !heldIds.has(target.id));
    }
  }
  // An account whose login the network just refused gets no more posts until it is reconnected. The others still go out.
  if (!options?.tryHeldAccounts) {
    const sendable: typeof apiTargets = [];
    for (const target of apiTargets) {
      const reason = holdReason(target.socialAccount);
      if (reason) await prisma.postTarget.update({ where: { id: target.id }, data: { status: "FAILED", failureReason: reason } });
      else sendable.push(target);
    }
    apiTargets = sendable;
  }
  if (apiTargets.length === 0) {
    await finalizePostStatus(postId, earlier.remoteId);
    return true;
  }

  const usable = apiTargets.filter(
    (target) => target.socialAccount.health !== "DISCONNECTED" && target.socialAccount.postformeAccountId,
  );

  if (usable.length === 0) {
    await prisma.postTarget.updateMany({
      where: { id: { in: apiTargets.map((target) => target.id) } },
      data: { status: "FAILED", failureReason: "No connected accounts are left on this post." },
    });
    await finalizePostStatus(postId, null);
    return true;
  }

  // Say so for the accounts that are left out, or the post would count as published everywhere.
  await failUnsent(apiTargets.filter((target) => !usable.includes(target)), "This account is not connected, so the post was not sent there. Reconnect it, then press Retry.");

  await handOver(post, usable, earlier.sendAt);
  return true;
}

const withDetails = {
  media: { include: { mediaAsset: true }, orderBy: { sortOrder: "asc" } },
  targets: { include: { socialAccount: true } },
} satisfies Prisma.PostInclude;

/** Hand a claimed post (PUBLISHING, no Post for Me id) to Post for Me for these targets only, and write down how it went. */
export async function handOver(post: Prisma.PostGetPayload<{ include: typeof withDetails }>, usable: typeof post.targets, at: Date) {
  const postId = post.id;
  const accounts = usable.map((target) => target.socialAccount);
  let handedOver = false;
  try {
    const adapter = postForMe();
    // Omit scheduled_at so Post for Me publishes immediately. Sending "now"
    // arrives in the past and is rejected with "scheduled_at must be in the future".
    const youtube = accounts.some((account) => account.platform === "YOUTUBE") ? await youtubeUploadExtras(postId) : undefined;
    // Written down before the call: if the answer is lost, or the server stops here, the post is looked up before a resend.
    await prisma.post.update({ where: { id: postId }, data: { sendAttemptedAt: at } });
    handedOver = true;
    const created = await adapter.createPost({
      youtube,
      postId: post.id,
      caption: post.caption,
      title: post.title,
      accountIds: accounts.map((account) => account.postformeAccountId!),
      mediaUrls: post.media.map((item) => item.mediaAsset.publicUrl).filter((url): url is string => Boolean(url)),
      // Safety net: an X or Bluesky caption over the limit is fitted in memory for this send only (nothing is saved).
      captionOverrides: publishOverrides(
        post.caption,
        usable
          .filter((target) => target.socialAccount.postformeAccountId)
          .map((target) => ({ platform: target.socialAccount.platform, accountId: target.socialAccount.postformeAccountId!, override: target.captionOverride })),
      ),
    });

    if (!created.id) throw new Error("Post for Me took the post but gave it no id.");

    await cancelPublish(post.jobId);
    await prisma.post.update({
      where: { id: postId },
      data: { postformePostId: created.id, status: "PUBLISHING", jobId: null, failureReason: null },
    });
    await prisma.postTarget.updateMany({
      where: { id: { in: usable.map((target) => target.id) } },
      data: { status: "PUBLISHING", failureReason: null },
    });

    if (created.results.length > 0) {
      await applyResults(postId, created.id, created.results);
    } else {
      await finalizePostStatus(postId, created.id, { keepPublishing: true });
    }
  } catch (error) {
    if (!handedOver || wasRefused(error)) {
      // Nothing was created, so this try leaves no trace to look up.
      await prisma.post.update({ where: { id: postId }, data: { sendAttemptedAt: post.sendAttemptedAt } });
      await failUnsent(usable, error instanceof Error ? error.message : "Publishing failed.");
      await finalizePostStatus(postId, null);
      return;
    }
    console.error("[sozal] send not confirmed", postId, error instanceof Error ? error.message : error);
    const current = await prisma.post.findUnique({ where: { id: postId }, include: withDetails });
    if (!current) return;
    const outcome = await settleEarlierSend(current);
    if (outcome.kind === "waiting") return;
    for (const target of usable) {
      const reason = (outcome.kind === "clear" && !outcome.held.has(target.id) && outcome.errors.get(target.id)) || NOT_CONFIRMED_REASON;
      await prisma.postTarget.updateMany({ where: { id: target.id, status: { not: "PUBLISHED" } }, data: { status: "FAILED", failureReason: reason } });
    }
    await finalizePostStatus(postId, outcome.kind === "clear" ? outcome.remoteId : null);
  }
}

/** Fail the targets that have not gone out. Reminders are not sent through Post for Me and keep waiting. */
async function failUnsent(targets: { id: string; status: string; socialAccount: { platform: string } }[], reason: string) {
  const ids = targets.filter((target) => target.status !== "PUBLISHED" && target.status !== "REMINDED" && !isReminderPlatform(target.socialAccount.platform)).map((target) => target.id);
  await prisma.postTarget.updateMany({ where: { id: { in: ids } }, data: { status: "FAILED", failureReason: reason } });
}

export async function applyResults(
  postId: string,
  remoteId: string | null,
  results: {
    accountId?: string | null;
    status: "success" | "failed" | "pending";
    error?: string | null;
    platformUrl?: string | null;
    metrics?: { likes?: number | null; comments?: number | null; views?: number | null; shares?: number | null } | null;
  }[],
) {
  const post = await prisma.post.findUnique({
    where: { id: postId },
    include: { targets: { include: { socialAccount: true } } },
  });
  if (!post) return;

  for (const target of post.targets) {
    if (isReminderPlatform(target.socialAccount.platform)) continue;
    const match =
      results.find((result) => result.accountId && result.accountId === target.socialAccount.postformeAccountId) ??
      (results.length === 1 && post.targets.filter((t) => !isReminderPlatform(t.socialAccount.platform)).length === 1
        ? results[0]
        : undefined);
    if (!match) continue;
    // Live is live: a late, repeated or unfinished answer never takes a published account back.
    if (target.status === "PUBLISHED" && match.status !== "success") continue;
    const status = match.status === "success" ? "PUBLISHED" : match.status === "failed" ? "FAILED" : "PUBLISHING";
    await prisma.postTarget.update({
      where: { id: target.id },
      data: {
        status,
        failureReason: match.status === "failed" ? (match.error?.trim() || GENERIC_FAILURE) : null,
        ...(match.platformUrl ? { platformUrl: match.platformUrl } : {}),
        ...(match.metrics
          ? {
              likes: match.metrics.likes ?? null,
              comments: match.metrics.comments ?? null,
              views: match.metrics.views ?? null,
              shares: match.metrics.shares ?? null,
              metricsSyncedAt: new Date(),
            }
          : {}),
      },
    });
    // Results are read again while other accounts are still pending. Only news says something about the login:
    // an old refusal must not flag an account that was reconnected since.
    if (status === target.status) continue;
    if (status === "FAILED" && accountProblem(match.error)) {
      await recordRefusedLogin(target.socialAccountId, match.error ?? "");
    } else if (status === "PUBLISHED" && target.socialAccount.loginFailedAt) {
      await loginWorksAgain({ id: target.socialAccountId });
    }
  }

  await finalizePostStatus(postId, remoteId ?? post.postformePostId);

  // The held account was reconnected while this post still waited for another network's answer.
  const free = post.targets.filter((target) => isHeldReason(target.failureReason) && !target.socialAccount.loginFailedAt);
  if (free.length > 0) await releaseHeldPosts(free.map((target) => target.socialAccountId));
}

/**
 * Roll target states up to the post. A reminder that was sent counts as done, like a
 * published target. With keepPublishing, a post whose remote targets have no result yet
 * stays PUBLISHING until the webhook reports back.
 */
export async function finalizePostStatus(postId: string, remoteId: string | null, options?: { keepPublishing?: boolean }) {
  const targets = await prisma.postTarget.findMany({ where: { postId } });
  // A post is only done once every target has an outcome; otherwise the first account's
  // result would mark the whole post published while the others are still in flight.
  if (targets.some((target) => target.status === "PUBLISHING")) {
    if (options?.keepPublishing) return;
    await prisma.post.update({ where: { id: postId }, data: { status: "PUBLISHING", postformePostId: remoteId ?? undefined } });
    return;
  }
  const failed = targets.filter((target) => target.status === "FAILED");
  const done = targets.filter((target) => target.status === "PUBLISHED" || target.status === "REMINDED");
  const status: "PUBLISHED" | "FAILED" | "PARTIAL" = failed.length === 0 ? "PUBLISHED" : done.length === 0 ? "FAILED" : "PARTIAL";
  const current = await prisma.post.findUnique({
    where: { id: postId },
    select: { postformePostId: true, status: true, workspaceId: true, title: true, caption: true, publishedAt: true },
  });
  await prisma.post.update({
    where: { id: postId },
    data: {
      postformePostId: remoteId ?? current?.postformePostId ?? null,
      status,
      publishedAt: status === "PUBLISHED" || status === "PARTIAL" ? (current?.publishedAt ?? new Date()) : null,
      failureReason: failed[0]?.failureReason ?? null,
      // A fresh failure (first time, or a retried post failing again) always resurfaces in the failed-posts banner.
      ...((status === "FAILED" || status === "PARTIAL") && current?.status !== "FAILED" && current?.status !== "PARTIAL"
        ? { failureDismissedAt: null }
        : {}),
    },
  });
  if (current && current.status !== status) {
    await notifyPostOutcome(postId, current.workspaceId, current.title || current.caption, status, failed.length, targets.length, failed[0]?.failureReason ?? null);
  }
}

async function notifyPostOutcome(
  postId: string,
  workspaceId: string,
  text: string,
  status: "PUBLISHED" | "FAILED" | "PARTIAL",
  failedCount: number,
  total: number,
  reason: string | null,
) {
  const snippet = (text || "Untitled post").replace(/\s+/g, " ").slice(0, 60);
  if (status === "PUBLISHED") {
    await notifyWorkspace(workspaceId, {
      kind: "POST_PUBLISHED",
      severity: "success",
      title: "Post published",
      body: snippet,
      actionUrl: `/dashboard/posts/${postId}`,
      actionLabel: "View post",
      dedupeKey: `post:${postId}:published`,
    });
    return;
  }
  await notifyWorkspace(workspaceId, {
    kind: "POST_FAILED",
    severity: "error",
    title: status === "PARTIAL" ? `Post failed on ${failedCount} of ${total} accounts` : "Post failed to publish",
    body: `${snippet}${reason ? ` · ${reason.slice(0, 200)}` : ""}`,
    actionUrl: `/dashboard/posts/${postId}`,
    actionLabel: "Review",
    dedupeKey: `post:${postId}:${status}`,
  });
}

/** A send never takes this long (its slowest calls give up after 45 seconds), so a post still "being sent" was cut off. */
const INTERRUPTED_MS = 15 * 60_000;
/** Later than this, a post waits for a person instead of going out by itself. */
const TOO_LATE_MS = 24 * 60 * 60_000;

/**
 * A restart or crash in the middle of a send leaves a post PUBLISHING without a Post for Me id, and nothing else looks at
 * it. Put it back in line: publishPost first asks Post for Me whether the interrupted try went out.
 */
export async function recoverInterruptedPosts() {
  const cutoff = new Date(Date.now() - INTERRUPTED_MS);
  const interrupted = { status: "PUBLISHING", postformePostId: null, updatedAt: { lte: cutoff } } satisfies Prisma.PostWhereInput;
  const posts = await prisma.post.findMany({ where: interrupted, select: { id: true, scheduledAt: true }, orderBy: { updatedAt: "asc" }, take: 20 });
  let recovered = 0;
  for (const { id, scheduledAt } of posts) {
    const late = scheduledAt !== null && Date.now() - scheduledAt.getTime() > TOO_LATE_MS;
    // Only one run gets the post: the write moves updatedAt past the cutoff.
    const claimed = await prisma.post.updateMany({
      where: { id, ...interrupted },
      data: late ? { updatedAt: new Date() } : { status: "SCHEDULED", scheduledAt: scheduledAt ?? new Date() },
    });
    if (claimed.count === 0) continue;
    console.warn("[sozal] recovered a post interrupted while sending", id, late ? "too late to send" : "back in line");
    recovered += 1;
    if (!late) continue;

    const post = await prisma.post.findUnique({ where: { id }, include: { targets: { include: { socialAccount: true } } } });
    if (!post) continue;
    const earlier = await settleEarlierSend(post);
    if (earlier.kind === "waiting") continue;
    // Reminders too: one that was never emailed must not count as done.
    await prisma.postTarget.updateMany({
      where: { postId: id, status: { notIn: ["PUBLISHED", "REMINDED"] } },
      data: {
        status: "FAILED",
        failureReason: earlier.kind === "unknown" ? earlier.reason : "Sending was interrupted, and the post is now more than a day late, so it was not sent. Press Retry to send it now.",
      },
    });
    if (earlier.kind === "clear") await prisma.postTarget.updateMany({ where: { id: { in: [...earlier.held] } }, data: { failureReason: NOT_CONFIRMED_REASON } });
    await finalizePostStatus(id, earlier.kind === "clear" ? earlier.remoteId : null);
  }
  return recovered;
}

export async function sweepDuePosts() {
  const recovered = await recoverInterruptedPosts();
  const due = await prisma.post.findMany({
    where: { status: "SCHEDULED", postformePostId: null, dismissedAt: null, scheduledAt: { lte: new Date() } },
    select: { id: true },
    take: 20,
  });
  for (const post of due) {
    await publishPost(post.id);
  }
  return due.length + recovered;
}

/** After this long without a result, ask whether Post for Me is still working on the post at all. */
const ASK_STATUS_MS = 30 * 60_000;

/**
 * Posts handed to Post for Me wait for a webhook to say how each account went. If the
 * webhook is not arriving (wrong URL after a server move, wrong secret) they would sit in
 * PUBLISHING forever, so ask Post for Me directly. A slow post keeps waiting while Post for Me
 * is still working on it, up to a day: calling it failed too early made people send it twice.
 */
export async function syncPublishingPosts() {
  const pending = await prisma.post.findMany({
    where: { status: "PUBLISHING", postformePostId: { not: null }, updatedAt: { lte: new Date(Date.now() - 15_000) } },
    select: { id: true, postformePostId: true, updatedAt: true, scheduledAt: true, sendAttemptedAt: true },
    orderBy: { updatedAt: "asc" },
    take: 10,
  });
  const adapter = postForMe();
  let settledCount = 0;
  for (const post of pending) {
    const remoteId = post.postformePostId!;
    const waitingMs = Date.now() - (post.sendAttemptedAt ?? post.scheduledAt ?? post.updatedAt).getTime();
    try {
      const settled = (await adapter.getPostResults(remoteId)).filter((result) => result.status !== "pending");
      if (settled.length > 0) {
        await applyResults(post.id, remoteId, settled);
        const open = await prisma.postTarget.count({ where: { postId: post.id, status: "PUBLISHING" } });
        if (open === 0) {
          settledCount += 1;
          continue;
        }
      }
      if (waitingMs > ASK_STATUS_MS) {
        const remote = (await adapter.findPosts(post.id)).find((item) => item.id === remoteId);
        const done = remote?.status === "processed";
        if (done) {
          // It may have finished after the results were read above, so read them again before calling anything failed.
          const last = (await adapter.getPostResults(remoteId)).filter((result) => result.status !== "pending");
          if (last.length > 0) await applyResults(post.id, remoteId, last);
        }
        if (done || waitingMs > STILL_SENDING_MS) {
          await prisma.postTarget.updateMany({
            where: { postId: post.id, status: "PUBLISHING" },
            data: {
              status: "FAILED",
              failureReason: done
                ? "Post for Me finished this post without saying how it went on this account, so it may have been posted. Check the network first."
                : "Post for Me was still working on this post after a day, so it may have been posted. Check the network first.",
            },
          });
          await finalizePostStatus(post.id, remoteId);
          settledCount += 1;
          continue;
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("[sozal] result sync", post.id, message);
      // Rate limited: stop now and let the next run continue, instead of judging posts we could not check.
      if (/\b429\b|rate.?limit/i.test(message)) break;
    }
    // Still waiting: go to the back of the line, so ten slow posts cannot keep newer ones from being checked.
    await prisma.post.update({ where: { id: post.id }, data: { updatedAt: new Date() } });
  }
  return settledCount;
}

/**
 * Targets left SCHEDULED long after their post was due (a webhook that never matched, or an
 * account that was dropped from the result list). Ask Post for Me what happened and record the
 * outcome with its error text, instead of leaving them SCHEDULED forever.
 */
export async function reconcileStuckTargets(limit = 25) {
  const cutoff = new Date(Date.now() - STUCK_GRACE_MS);
  const stuck = await prisma.postTarget.findMany({
    where: { status: "SCHEDULED", post: { scheduledAt: { lte: cutoff }, status: { not: "DRAFT" } }, socialAccount: { platform: { not: "QUORA" } } },
    include: { socialAccount: true, post: { select: { id: true, status: true, scheduledAt: true, postformePostId: true } } },
    orderBy: { post: { scheduledAt: "asc" } },
    take: 200,
  });
  const byPost = new Map<string, typeof stuck>();
  for (const target of stuck) byPost.set(target.postId, [...(byPost.get(target.postId) ?? []), target]);

  const adapter = postForMe();
  let fixed = 0;
  let posts = 0;
  for (const [postId, targets] of byPost) {
    if (posts >= limit) break;
    const post = targets[0].post;
    if (post.status === "SCHEDULED" && !post.postformePostId) continue; // sweepDuePosts owns this one
    posts += 1;
    let results: RemoteResultLike[] | null = null;
    if (post.postformePostId) {
      try {
        results = await adapter.getPostResults(post.postformePostId);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error("[sozal] stuck target reconcile", postId, message);
        if (/\b429\b|rate.?limit/i.test(message)) break;
      }
    }
    const dueForMs = Date.now() - (post.scheduledAt?.getTime() ?? Date.now());
    const settled: RemoteResultLike[] = [];
    let changed = 0;
    for (const target of targets) {
      if (isReminderPlatform(target.socialAccount.platform)) continue;
      const verdict = judgeStuckTarget({ id: target.id, accountId: target.socialAccount.postformeAccountId }, results, {
        dueForMs,
        hasRemoteId: Boolean(post.postformePostId),
        postStatus: post.status,
      });
      if (verdict.kind === "fail") {
        await prisma.postTarget.update({ where: { id: target.id }, data: { status: "FAILED", failureReason: verdict.reason } });
        fixed += 1;
        changed += 1;
      } else if (verdict.kind === "result") {
        settled.push(verdict.result);
        fixed += 1;
        changed += 1;
      }
    }
    // applyResults writes PUBLISHED/FAILED (with the network's error text) and rolls the post status up.
    if (changed > 0) {
      await applyResults(postId, post.postformePostId, settled);
    }
  }
  return fixed;
}

/** Pull fresh likes/comments/views/shares for published targets from each account's feed. */
export async function refreshMetrics(where: Prisma.PostTargetWhereInput) {
  const targets = await prisma.postTarget.findMany({
    where: { ...where, status: "PUBLISHED", platformUrl: { not: null }, socialAccount: { postformeAccountId: { not: null } } },
    include: { socialAccount: true },
    take: 300,
  });
  const adapter = postForMe();
  const byAccount = new Map<string, typeof targets>();
  for (const target of targets) {
    const key = target.socialAccount.postformeAccountId!;
    byAccount.set(key, [...(byAccount.get(key) ?? []), target]);
  }
  let updated = 0;
  for (const [accountId, list] of byAccount) {
    try {
      const feed = await adapter.getFeedMetrics(accountId);
      for (const target of list) {
        const hit = feed.find((item) => sameStoredPost(item.platformUrl, target.platformUrl));
        if (!hit?.metrics) continue;
        await prisma.postTarget.update({
          where: { id: target.id },
          data: {
            likes: hit.metrics.likes ?? null,
            comments: hit.metrics.comments ?? null,
            views: hit.metrics.views ?? null,
            shares: hit.metrics.shares ?? null,
            metricsSyncedAt: new Date(),
          },
        });
        updated += 1;
      }
    } catch (error) {
      console.error("[sozal] metrics refresh", accountId, error instanceof Error ? error.message : error);
    }
  }
  return updated;
}

export type ResultPayload = Prisma.JsonObject;
