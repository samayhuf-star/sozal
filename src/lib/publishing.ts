import "server-only";

import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { cancelPublish, enqueuePublish } from "@/lib/jobs/queue";
import { postForMe } from "@/lib/postforme";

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

  const accounts = post.targets
    .map((target) => target.socialAccount)
    .filter((account) => account.health !== "DISCONNECTED" && account.postformeAccountId);

  if (accounts.length === 0) {
    await prisma.post.update({
      where: { id: postId },
      data: { status: "FAILED", failureReason: "No connected accounts are left on this post." },
    });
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
      captionOverrides: post.targets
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
      where: { postId },
      data: { status: "PUBLISHING", failureReason: null },
    });

    if (created.results.length > 0) {
      await applyResults(postId, created.id, created.results);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Publishing failed.";
    await prisma.post.update({
      where: { id: postId },
      data: { status: "FAILED", failureReason: message },
    });
    await prisma.postTarget.updateMany({
      where: { postId },
      data: { status: "FAILED", failureReason: message },
    });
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

  const targets = await prisma.postTarget.findMany({ where: { postId } });
  const failed = targets.filter((target) => target.status === "FAILED");
  const published = targets.filter((target) => target.status === "PUBLISHED");
  const status = failed.length === 0 ? "PUBLISHED" : published.length === 0 ? "FAILED" : "PARTIAL";
  await prisma.post.update({
    where: { id: postId },
    data: {
      postformePostId: remoteId ?? post.postformePostId,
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
