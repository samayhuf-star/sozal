"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { entitlementsFor } from "@/lib/entitlements";
import { rollUsagePeriod } from "@/lib/limits";
import { cancelPublish } from "@/lib/jobs/queue";
import { isReminderPlatform, normalizeQuoraLink, platformById } from "@/lib/platforms";
import { publishPost, schedulePostJob } from "@/lib/publishing";
import { replaceDateKeepTime, zonedInputToUtc } from "@/lib/time";

async function editorContext() {
  const user = await requireUser();
  const { current } = await resolveWorkspace(user.id);
  if (!current) return { error: "Create a brand first." as const };
  if (!hasRole(current.role, "EDITOR")) return { error: "You have view-only access to this brand." as const };
  return { user, current };
}

export async function savePost(input: {
  postId?: string;
  title?: string;
  caption: string;
  timezone: string;
  scheduledLocal?: string;
  intent: "draft" | "schedule" | "now";
  accountIds: string[];
  overrides: { accountId: string; caption: string }[];
  /** Quora question links, one per Quora account. Blank means a profile or Space post. */
  links?: { accountId: string; url: string }[];
  mediaIds: string[];
}) {
  const context = await editorContext();
  if ("error" in context) return { ok: false as const, error: context.error };
  const { user, current } = context;
  const workspace = current.workspace;
  const entitlements = entitlementsFor(workspace.billingAccount, workspace.billingAccount.owner?.email);

  const caption = input.caption.trim();
  const title = input.title?.trim() || null;
  if (caption.length === 0 && input.intent !== "draft") return { ok: false as const, error: "Write a caption before publishing." };
  if (caption.length > 10000) return { ok: false as const, error: "Caption is too long." };
  if (input.accountIds.length === 0 && input.intent !== "draft") {
    return { ok: false as const, error: "Select at least one account." };
  }

  const accounts = await prisma.socialAccount.findMany({
    where: { id: { in: input.accountIds }, workspaceId: workspace.id, health: { not: "DISCONNECTED" } },
  });
  if (accounts.length !== input.accountIds.length && input.intent !== "draft") {
    return { ok: false as const, error: "One of the selected accounts is not connected." };
  }

  const links = new Map<string, string | null>();
  for (const item of input.links ?? []) {
    const account = accounts.find((row) => row.id === item.accountId);
    if (!account || !isReminderPlatform(account.platform)) continue;
    const link = normalizeQuoraLink(item.url);
    if (!link.ok) return { ok: false as const, error: link.error };
    links.set(item.accountId, link.url);
  }

  const media = await prisma.mediaAsset.findMany({
    where: { id: { in: input.mediaIds }, workspaceId: workspace.id, status: "ready" },
  });
  if (media.length !== input.mediaIds.length) return { ok: false as const, error: "One of the files is still uploading." };
  const videos = media.filter((item) => item.kind === "VIDEO");
  const images = media.filter((item) => item.kind === "IMAGE");
  if (videos.length > 1) return { ok: false as const, error: "A post can include one video." };
  if (videos.length && images.length) return { ok: false as const, error: "Use images or a video, not both." };

  if (input.intent !== "draft" && !entitlements.active) {
    return { ok: false as const, error: "Your trial has ended. Choose a plan to publish." };
  }

  let scheduledAt: Date | null = null;
  if (input.intent === "now") scheduledAt = new Date();
  if (input.intent === "schedule") {
    if (!input.scheduledLocal) return { ok: false as const, error: "Pick a date and time." };
    scheduledAt = zonedInputToUtc(input.scheduledLocal, input.timezone || workspace.timezone);
    if (Number.isNaN(scheduledAt.getTime())) return { ok: false as const, error: "That date is not valid." };
    if (scheduledAt.getTime() < Date.now() + 30_000) {
      return { ok: false as const, error: "Schedule at least a minute ahead, or use Post now." };
    }
  }
  if (input.intent === "draft" && input.scheduledLocal) {
    scheduledAt = zonedInputToUtc(input.scheduledLocal, input.timezone || workspace.timezone);
  }

  const existing = input.postId
    ? await prisma.post.findFirst({ where: { id: input.postId, workspaceId: workspace.id } })
    : null;
  if (input.postId && !existing) return { ok: false as const, error: "That post is no longer here." };
  if (existing && (existing.status === "PUBLISHED" || existing.status === "PUBLISHING")) {
    return { ok: false as const, error: "This post has already been sent." };
  }

  if (input.intent !== "draft" && !existing?.countedAt) {
    const usage = await rollUsagePeriod(workspace.id, workspace.timezone);
    if (usage && usage.postsThisPeriod >= entitlements.monthlyPosts) {
      return { ok: false as const, error: `This brand has used its ${entitlements.monthlyPosts} posts for the month.` };
    }
  }

  const status = input.intent === "draft" ? "DRAFT" : "SCHEDULED";
  const post = existing
    ? await prisma.post.update({
        where: { id: existing.id },
        data: {
          title,
          caption,
          timezone: input.timezone || workspace.timezone,
          scheduledAt,
          status,
          failureReason: null,
          authorId: user.id,
        },
      })
    : await prisma.post.create({
        data: {
          workspaceId: workspace.id,
          authorId: user.id,
          title,
          caption,
          timezone: input.timezone || workspace.timezone,
          scheduledAt,
          status,
        },
      });

  await prisma.postTarget.deleteMany({ where: { postId: post.id } });
  if (input.accountIds.length) {
    await prisma.postTarget.createMany({
      data: input.accountIds.map((accountId) => ({
        postId: post.id,
        socialAccountId: accountId,
        captionOverride: input.overrides.find((item) => item.accountId === accountId)?.caption?.trim() || null,
        linkUrl: links.get(accountId) ?? null,
        status: status === "DRAFT" ? "PENDING" : "SCHEDULED",
      })),
    });
  }
  await prisma.postMedia.deleteMany({ where: { postId: post.id } });
  if (media.length) {
    await prisma.postMedia.createMany({
      data: input.mediaIds.map((mediaAssetId, sortOrder) => ({ postId: post.id, mediaAssetId, sortOrder })),
    });
  }

  if (input.intent !== "draft" && !existing?.countedAt) {
    await prisma.post.update({ where: { id: post.id }, data: { countedAt: new Date() } });
    await prisma.workspace.update({ where: { id: workspace.id }, data: { postsThisPeriod: { increment: 1 } } });
  }

  if (status === "SCHEDULED" && scheduledAt) {
    if (input.intent === "now") {
      // Do not also enqueue a due job: the worker and the 8s sweep would publish again.
      await publishPost(post.id);
    } else {
      await schedulePostJob(post.id, scheduledAt);
    }
  }

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/calendar");
  redirect(`/dashboard/posts/${post.id}`);
}

export async function reschedulePost(postId: string, day: string) {
  const context = await editorContext();
  if ("error" in context) return { ok: false as const, error: context.error };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false as const, error: "That day is not valid." };
  const post = await prisma.post.findFirst({ where: { id: postId, workspaceId: context.current.workspaceId } });
  if (!post) return { ok: false as const, error: "Post not found." };
  if (post.status === "PUBLISHED" || post.status === "PUBLISHING") {
    return { ok: false as const, error: "Published posts stay on the day they went out." };
  }
  const scheduledAt = replaceDateKeepTime(post.scheduledAt, day, post.timezone);
  const nextStatus = post.status === "FAILED" ? "SCHEDULED" : post.status;
  await prisma.post.update({
    where: { id: post.id },
    data: { scheduledAt, status: nextStatus, failureReason: nextStatus === "SCHEDULED" ? null : post.failureReason },
  });
  if (nextStatus === "SCHEDULED") await schedulePostJob(post.id, scheduledAt);
  revalidatePath("/dashboard/calendar");
  return { ok: true as const };
}

export async function retryPost(postId: string) {
  const context = await editorContext();
  if ("error" in context) return { ok: false as const, error: context.error };
  const post = await prisma.post.findFirst({ where: { id: postId, workspaceId: context.current.workspaceId } });
  if (!post) return { ok: false as const, error: "Post not found." };
  if (post.status !== "FAILED" && post.status !== "PARTIAL") {
    return { ok: false as const, error: "Only a failed post can be retried." };
  }
  const when = new Date();
  await cancelPublish(post.jobId);
  await prisma.post.update({
    where: { id: post.id },
    data: { status: "SCHEDULED", scheduledAt: when, failureReason: null, postformePostId: null, jobId: null },
  });
  await prisma.postTarget.updateMany({
    where: { postId: post.id, status: "FAILED" },
    data: { status: "SCHEDULED", failureReason: null },
  });
  await publishPost(post.id);
  revalidatePath(`/dashboard/posts/${post.id}`);
  revalidatePath("/dashboard/calendar");
  return { ok: true as const };
}

export async function approveQueuePost(postId: string) {
  const context = await editorContext();
  if ("error" in context) return { ok: false as const, error: context.error };
  const post = await prisma.post.findFirst({ where: { id: postId, workspaceId: context.current.workspaceId } });
  if (!post) return { ok: false as const, error: "That post is gone." };

  if (post.status === "FAILED" || post.status === "PARTIAL" || post.status === "SCHEDULED") {
    if (post.status !== "SCHEDULED") {
      await prisma.post.update({
        where: { id: post.id },
        data: { status: "SCHEDULED", scheduledAt: new Date(), failureReason: null },
      });
    }
    await publishPost(post.id);
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/calendar");
    return { ok: true as const };
  }

  if (post.status === "DRAFT") {
    const when = post.scheduledAt && post.scheduledAt.getTime() > Date.now() + 60_000
      ? post.scheduledAt
      : new Date(Date.now() + 60 * 60 * 1000);
    await prisma.post.update({ where: { id: post.id }, data: { status: "SCHEDULED", scheduledAt: when, failureReason: null } });
    await schedulePostJob(post.id, when);
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/calendar");
    return { ok: true as const };
  }

  return { ok: false as const, error: "This post is already on its way." };
}

export async function skipQueuePost(postId: string) {
  const context = await editorContext();
  if ("error" in context) return { ok: false as const, error: context.error };
  const post = await prisma.post.findFirst({ where: { id: postId, workspaceId: context.current.workspaceId } });
  if (!post) return { ok: false as const, error: "That post is gone." };
  if (post.status === "PUBLISHED" || post.status === "PUBLISHING") {
    return { ok: false as const, error: "That post has already gone out." };
  }
  await cancelPublish(post.jobId);
  await prisma.post.update({
    where: { id: post.id },
    data: { status: "DRAFT", scheduledAt: null, jobId: null, failureReason: null },
  });
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/calendar");
  return { ok: true as const };
}

export async function approveQueuePosts(postIds: string[]) {
  const context = await editorContext();
  if ("error" in context) {
    return { ok: false as const, error: context.error, approved: [] as string[], failed: postIds.map((id) => ({ id, error: context.error })) };
  }
  const unique = [...new Set(postIds.filter(Boolean))].slice(0, 200);
  const approved: string[] = [];
  const failed: { id: string; error: string }[] = [];
  for (const id of unique) {
    const result = await approveQueuePost(id);
    if (result.ok) approved.push(id);
    else failed.push({ id, error: result.error ?? "That post could not be updated." });
  }
  return { ok: failed.length === 0, approved, failed, error: failed[0]?.error };
}

export async function skipQueuePosts(postIds: string[]) {
  const context = await editorContext();
  if ("error" in context) {
    return { ok: false as const, error: context.error, approved: [] as string[], failed: postIds.map((id) => ({ id, error: context.error })) };
  }
  const unique = [...new Set(postIds.filter(Boolean))].slice(0, 200);
  const approved: string[] = [];
  const failed: { id: string; error: string }[] = [];
  for (const id of unique) {
    const result = await skipQueuePost(id);
    if (result.ok) approved.push(id);
    else failed.push({ id, error: result.error ?? "That post could not be updated." });
  }
  return { ok: failed.length === 0, approved, failed, error: failed[0]?.error };
}

export async function approveAllQueuePosts(network?: string) {
  const context = await editorContext();
  if ("error" in context) {
    return { ok: false as const, error: context.error, approved: [] as string[], failed: [] as { id: string; error: string }[] };
  }
  const posts = await prisma.post.findMany({
    where: {
      workspaceId: context.current.workspaceId,
      status: { in: ["DRAFT", "SCHEDULED", "FAILED", "PARTIAL"] },
    },
    include: { targets: { include: { socialAccount: true } } },
  });
  const ids = posts
    .filter((post) => post.status !== "DRAFT" || post.scheduledAt)
    .filter((post) => {
      if (!network) return true;
      const label = platformById(post.targets[0]?.socialAccount.platform ?? "")?.label ?? "Sozal";
      return label === network;
    })
    .map((post) => post.id);
  return approveQueuePosts(ids);
}

/** A reminder network (Quora) was posted by hand: record it, with the live link if given. */
export async function markReminderPosted(targetId: string, url?: string) {
  const context = await editorContext();
  if ("error" in context) return { ok: false as const, error: context.error };
  const target = await prisma.postTarget.findFirst({
    where: { id: targetId, post: { workspaceId: context.current.workspaceId } },
    include: { socialAccount: true },
  });
  if (!target || !isReminderPlatform(target.socialAccount.platform)) return { ok: false as const, error: "That reminder is gone." };
  if (target.status !== "REMINDED" && target.status !== "FAILED") {
    return { ok: false as const, error: "This one is not waiting to be posted." };
  }
  const link = normalizeQuoraLink(url);
  if (!link.ok) return { ok: false as const, error: link.error };
  await prisma.postTarget.update({
    where: { id: target.id },
    data: { status: "PUBLISHED", failureReason: null, platformUrl: link.url ?? target.linkUrl },
  });
  const targets = await prisma.postTarget.findMany({ where: { postId: target.postId } });
  const failed = targets.filter((row) => row.status === "FAILED");
  const done = targets.filter((row) => row.status === "PUBLISHED" || row.status === "REMINDED");
  await prisma.post.update({
    where: { id: target.postId },
    data: {
      status: failed.length === 0 ? "PUBLISHED" : done.length === 0 ? "FAILED" : "PARTIAL",
      failureReason: failed[0]?.failureReason ?? null,
      publishedAt: new Date(),
    },
  });
  revalidatePath(`/dashboard/posts/${target.postId}`);
  revalidatePath("/dashboard/calendar");
  return { ok: true as const };
}

export async function deleteDraft(postId: string) {
  const context = await editorContext();
  if ("error" in context) return { ok: false as const, error: context.error };
  const post = await prisma.post.findFirst({ where: { id: postId, workspaceId: context.current.workspaceId } });
  if (!post || post.status !== "DRAFT") return { ok: false as const, error: "Only drafts can be deleted." };
  await prisma.post.delete({ where: { id: post.id } });
  revalidatePath("/dashboard/calendar");
  redirect("/dashboard/calendar");
}
