import "server-only";

import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { cancelPublish, enqueuePublish } from "@/lib/jobs/queue";
import { isReminderPlatform } from "@/lib/platforms";
import { postForMe } from "@/lib/postforme";
import { sendDueReminders } from "@/lib/reminders";

export async function schedulePostJob(postId: string, when: Date) {
  const post = await prisma.post.findUnique({ where: { id: postId } });
  if (!post) return;
  await cancelPublish(post.jobId);
  const jobId = await enqueuePublish(postId, when);
  await prisma.post.update({ where: { id: postId }, data: { jobId } });
}

export async function publishPost(postId: string) {
  // Claim only posts that have not already been handed to Post for Me. Returning
  // status to SCHEDULED after createPost used to let the 8s due-post sweep and
  // the immediate job both create more remote posts from one Publish click.
  const claimed = await prisma.post.updateMany({
    where: { id: postId, postformePostId: null, status: { in: ["SCHEDULED", "FAILED", "PARTIAL"] } },
    data: { status: "PUBLISHING", failureReason: null },
  });
  if (claimed.count === 0) return;

  const post = await prisma.post.findUnique({
    where: { id: postId },
    include: {
      media: { include: { mediaAsset: true }, orderBy: { sortOrder: "asc" } },
      targets: { include: { socialAccount: true } },
    },
  });
  if (!post) return;
  if (post.postformePostId) return;

  // Networks with no posting API (Quora) never go to Post for Me: their author gets an
  // email with the text instead, and the target waits as REMINDED until marked posted.
  await sendDueReminders(postId);

  const apiTargets = post.targets.filter(
    (target) => !isReminderPlatform(target.socialAccount.platform) && target.status !== "PUBLISHED",
  );
  if (apiTargets.length === 0) {
    await finalizePostStatus(postId, null);
    return;
  }

  const usable = apiTargets.filter(
    (target) => target.socialAccount.health !== "DISCONNECTED" && target.socialAccount.postformeAccountId,
  );
  const accounts = usable.map((target) => target.socialAccount);

  if (accounts.length === 0) {
    await prisma.postTarget.updateMany({
      where: { id: { in: apiTargets.map((target) => target.id) } },
      data: { status: "FAILED", failureReason: "No connected accounts are left on this post." },
    });
    await finalizePostStatus(postId, null);
    return;
  }

  try {
    const adapter = postForMe();
    // Omit scheduled_at so Post for Me publishes immediately. Sending "now"
    // arrives in the past and is rejected with "scheduled_at must be in the future".
    const created = await adapter.createPost({
      postId: post.id,
      caption: post.caption,
      title: post.title,
      accountIds: accounts.map((account) => account.postformeAccountId!),
      mediaUrls: post.media.map((item) => item.mediaAsset.publicUrl).filter((url): url is string => Boolean(url)),
      captionOverrides: usable
        .filter((target) => target.captionOverride && target.socialAccount.postformeAccountId)
        .map((target) => ({
          accountId: target.socialAccount.postformeAccountId!,
          caption: target.captionOverride!,
        })),
    });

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
    const message = error instanceof Error ? error.message : "Publishing failed.";
    await prisma.postTarget.updateMany({
      where: { id: { in: usable.map((target) => target.id) } },
      data: { status: "FAILED", failureReason: message },
    });
    await finalizePostStatus(postId, null);
  }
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
      (results.length === 1 ? results[0] : undefined);
    if (!match) continue;
    await prisma.postTarget.update({
      where: { id: target.id },
      data: {
        status: match.status === "success" ? "PUBLISHED" : match.status === "failed" ? "FAILED" : "PUBLISHING",
        failureReason: match.error ?? null,
        platformUrl: match.platformUrl ?? null,
        likes: match.metrics?.likes ?? null,
        comments: match.metrics?.comments ?? null,
        views: match.metrics?.views ?? null,
        shares: match.metrics?.shares ?? null,
        metricsSyncedAt: match.metrics ? new Date() : null,
      },
    });
  }

  await finalizePostStatus(postId, remoteId ?? post.postformePostId);
}

/**
 * Roll target states up to the post. A reminder that was sent counts as done, like a
 * published target. With keepPublishing, a post whose remote targets have no result yet
 * stays PUBLISHING until the webhook reports back.
 */
async function finalizePostStatus(postId: string, remoteId: string | null, options?: { keepPublishing?: boolean }) {
  const targets = await prisma.postTarget.findMany({ where: { postId } });
  if (options?.keepPublishing && targets.some((target) => target.status === "PUBLISHING")) return;
  const failed = targets.filter((target) => target.status === "FAILED");
  const done = targets.filter((target) => target.status === "PUBLISHED" || target.status === "REMINDED");
  const status = failed.length === 0 ? "PUBLISHED" : done.length === 0 ? "FAILED" : "PARTIAL";
  const current = await prisma.post.findUnique({ where: { id: postId }, select: { postformePostId: true } });
  await prisma.post.update({
    where: { id: postId },
    data: {
      postformePostId: remoteId ?? current?.postformePostId ?? null,
      status,
      publishedAt: status === "PUBLISHED" || status === "PARTIAL" ? new Date() : null,
      failureReason: failed[0]?.failureReason ?? null,
    },
  });
}

export async function sweepDuePosts() {
  const due = await prisma.post.findMany({
    where: { status: "SCHEDULED", postformePostId: null, scheduledAt: { lte: new Date() } },
    select: { id: true },
    take: 20,
  });
  for (const post of due) {
    await publishPost(post.id);
  }
}

export type ResultPayload = Prisma.JsonObject;
