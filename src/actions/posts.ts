"use server";

import { revalidatePath } from "next/cache";
import { actionError, safeAction } from "@/lib/api-error";
import { audit } from "@/lib/audit";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { resolveDisconnectedTargets } from "@/lib/account-replacement";
import { prisma } from "@/lib/db";
import { rollUsagePeriod } from "@/lib/limits";
import { cancelPublish } from "@/lib/jobs/queue";
import { canDismiss, deleteMode, dismissData, reconnectBlock } from "@/lib/post-queue";
import { recordApproval } from "@/lib/post-approval";
import { isReminderPlatform, normalizeQuoraLink, platformById } from "@/lib/platforms";
import { swapPostMedia } from "@/lib/post-media";
import { publishPost, schedulePostJob } from "@/lib/publishing";
import { replaceDateKeepTime, zonedInputToUtc } from "@/lib/time";

async function editorContext() {
  const user = await requireUser();
  const { current, all } = await resolveWorkspace(user.id);
  if (!current) return { error: "Create a brand first." as const };
  if (all) return { error: "Pick a brand tab first to create or change posts." as const, all: true as const };
  if (!hasRole(current.role, "EDITOR")) return { error: "You have view-only access to this brand." as const };
  return { user, current };
}

/** Brands the queue is showing (one brand tab, or every brand on the All tab) that the user can edit. */
async function queueScope() {
  const user = await requireUser();
  const { scope } = await resolveWorkspace(user.id);
  const ids = scope.filter((member) => hasRole(member.role, "EDITOR")).map((member) => member.workspaceId);
  if (ids.length === 0) return { error: "You have view-only access to this brand." as const };
  return { ids };
}

/** Context for acting on an existing post: works from any brand the user can edit, including the All tab. */
async function postContext(postId: string) {
  const user = await requireUser();
  const { memberships } = await resolveWorkspace(user.id);
  const editable = memberships.filter((member) => hasRole(member.role, "EDITOR")).map((member) => member.workspaceId);
  const post = await prisma.post.findFirst({ where: { id: postId, workspaceId: { in: editable } } });
  return { user, post };
}

type SavePostInput = Parameters<typeof savePostInner>[0];

/**
 * Save, schedule or publish a post. Returns `{ ok: true, postId, intent }` (the composer navigates)
 * or `{ ok: false, error: { code, message, hint } }`; nothing is thrown to the client.
 */
export async function savePost(input: SavePostInput) {
  return safeAction("savePost", async () => {
    const result = await savePostInner(input);
    if (!result.ok) return actionError("VALIDATION", result.error ?? "Could not save the post.");
    return result;
  });
}

/** Turn an unexpected throw into the `{ ok: false, error: string }` shape these actions already use. */
async function guard<T extends { ok: boolean }>(name: string, run: () => Promise<T>): Promise<T | { ok: false; error: string }> {
  const result = await safeAction(name, run);
  if (!result.ok && "error" in result && typeof result.error === "object" && result.error) {
    return { ok: false as const, error: [result.error.message, result.error.hint].filter(Boolean).join(" ") };
  }
  return result as T;
}

async function savePostInner(input: {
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
  if (existing && existing.status === "PARTIAL") {
    // Some accounts already have this post live; saving would recreate every target and post it there again.
    return { ok: false as const, error: "Part of this post is already live. Use Retry to resend only the failed accounts." };
  }

  if (input.intent !== "draft" && !existing?.countedAt) {
    await rollUsagePeriod(workspace.id, workspace.timezone);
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
          // Clear a failed post's old Post for Me id, or publishPost would skip it without a word.
          postformePostId: null,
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
      const handed = await publishPost(post.id);
      if (!handed) {
        const after = await prisma.post.findUnique({ where: { id: post.id }, select: { status: true } });
        if (after?.status !== "PUBLISHING" && after?.status !== "PUBLISHED") {
          console.error("[sozal] publish now did nothing", post.id, after?.status);
          return { ok: false as const, error: "The post was saved but could not be sent. Open it and press Publish again." };
        }
      }
    } else {
      await schedulePostJob(post.id, scheduledAt);
    }
  }

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/calendar");
  return { ok: true as const, postId: post.id, intent: input.intent };
}

export async function reschedulePost(postId: string, day: string) {
  return guard("reschedulePost", () => reschedulePostInner(postId, day));
}

async function reschedulePostInner(postId: string, day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false as const, error: "That day is not valid." };
  const { post } = await postContext(postId);
  if (!post) return { ok: false as const, error: "Post not found." };
  if (post.status === "PUBLISHED" || post.status === "PUBLISHING") {
    return { ok: false as const, error: "Published posts stay on the day they went out." };
  }
  const scheduledAt = replaceDateKeepTime(post.scheduledAt, day, post.timezone);
  // The publisher sends anything that is due, so a past time would put the post live within seconds.
  if (scheduledAt.getTime() <= Date.now()) return { ok: false as const, error: "That time has already passed. Pick a later day, or open the post to change its time." };
  const revive = post.status === "FAILED" || post.status === "PARTIAL";
  const nextStatus = revive ? "SCHEDULED" : post.status;
  await prisma.post.update({
    where: { id: post.id },
    data: {
      scheduledAt,
      status: nextStatus,
      failureReason: nextStatus === "SCHEDULED" ? null : post.failureReason,
      dismissedAt: null,
      // A failed post moved to a new day must be sendable again: publishPost skips posts that still carry a Post for Me id.
      ...(revive ? { postformePostId: null } : {}),
    },
  });
  if (revive) {
    // Only the failed/pending accounts go again; targets that already published stay as they are.
    await prisma.postTarget.updateMany({
      where: { postId: post.id, status: { in: ["FAILED", "PENDING"] } },
      data: { status: "SCHEDULED", failureReason: null },
    });
  }
  if (nextStatus === "SCHEDULED") {
    await cancelPublish(post.jobId);
    await schedulePostJob(post.id, scheduledAt);
  }
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/calendar");
  return { ok: true as const };
}

/** For a failed/partial post: a clear error when every failed or pending target is on a DISCONNECTED account. */
async function reconnectMessage(postId: string) {
  const targets = await prisma.postTarget.findMany({ where: { postId }, include: { socialAccount: true } });
  return reconnectBlock(targets, (platform) => platformById(platform)?.label ?? platform);
}

export async function retryPost(postId: string) {
  return guard("retryPost", () => retryPostInner(postId));
}

async function retryPostInner(postId: string) {
  const { post } = await postContext(postId);
  if (!post) return { ok: false as const, error: "Post not found." };
  if (post.status !== "FAILED" && post.status !== "PARTIAL") {
    return { ok: false as const, error: "Only a failed post can be retried." };
  }
  // A failed target on an old disconnected account row moves to the live reconnected account first.
  const resolved = await resolveDisconnectedTargets(post.id);
  if (resolved.removed > 0) {
    const after = await prisma.post.findUnique({ where: { id: post.id }, select: { status: true } });
    // The only failures were duplicates of an account that already published this post: nothing to resend.
    if (after?.status === "PUBLISHED") {
      revalidatePath("/dashboard/posts/" + post.id);
      revalidatePath("/dashboard/history");
      return { ok: true as const };
    }
  }
  const blocked = await reconnectMessage(post.id);
  if (blocked) return { ok: false as const, error: blocked };
  const when = new Date();
  await cancelPublish(post.jobId);
  await prisma.post.update({
    where: { id: post.id },
    data: { status: "SCHEDULED", scheduledAt: when, failureReason: null, postformePostId: null, jobId: null, dismissedAt: null },
  });
  await prisma.postTarget.updateMany({
    where: { postId: post.id, status: "FAILED" },
    data: { status: "SCHEDULED", failureReason: null },
  });
  await publishPost(post.id, { tryHeldAccounts: true });
  revalidatePath(`/dashboard/posts/${post.id}`);
  revalidatePath("/dashboard/calendar");
  // Failed again on the spot (held, or refused): say why instead of "Sent again".
  const now = await prisma.post.findUnique({ where: { id: post.id }, select: { status: true, failureReason: true } });
  if ((now?.status === "FAILED" || now?.status === "PARTIAL") && now.failureReason) return { ok: false as const, error: now.failureReason };
  return { ok: true as const };
}

export async function approveQueuePost(postId: string) {
  const { user, post } = await postContext(postId);
  if (!post) return { ok: false as const, error: "That post is gone." };
  if (!["DRAFT", "SCHEDULED", "FAILED", "PARTIAL"].includes(post.status)) return { ok: false as const, error: "This post is already on its way." };
  const now = Date.now();
  const futureDate = post.scheduledAt && post.scheduledAt.getTime() > now + 60_000 ? post.scheduledAt : null;

  // Approving keeps a scheduled post on its date. It used to publish straight away,
  // which put a whole month of scheduled posts live at once.
  if (post.status === "SCHEDULED" && futureDate) {
    await recordApproval(user, post.id);
    if (post.dismissedAt) await prisma.post.update({ where: { id: post.id }, data: { dismissedAt: null } });
    await schedulePostJob(post.id, futureDate);
    await audit({ actorId: user.id, action: "post.approve", entityType: "post", entityId: post.id, metadata: { result: "kept_schedule", scheduledAt: futureDate.toISOString() } });
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/calendar");
    return { ok: true as const };
  }

  if (post.status === "FAILED" || post.status === "PARTIAL" || post.status === "SCHEDULED") {
    if (post.status !== "SCHEDULED") {
      await resolveDisconnectedTargets(post.id);
      const blocked = await reconnectMessage(post.id);
      if (blocked) return { ok: false as const, error: blocked };
      await recordApproval(user, post.id);
      // A failed post whose date is still ahead goes back on its date; one whose date has passed is retried now.
      await prisma.post.update({
        where: { id: post.id },
        data: { status: "SCHEDULED", scheduledAt: futureDate ?? new Date(), failureReason: null, postformePostId: null, jobId: null, dismissedAt: null },
      });
      if (futureDate) {
        await schedulePostJob(post.id, futureDate);
        await audit({ actorId: user.id, action: "post.approve", entityType: "post", entityId: post.id, metadata: { result: "rescheduled", from: post.status, scheduledAt: futureDate.toISOString() } });
        revalidatePath("/dashboard");
        revalidatePath("/dashboard/calendar");
        return { ok: true as const };
      }
    }
    if (post.status === "SCHEDULED") await recordApproval(user, post.id);
    if (post.dismissedAt) await prisma.post.update({ where: { id: post.id }, data: { dismissedAt: null } });
    await audit({ actorId: user.id, action: "post.approve", entityType: "post", entityId: post.id, metadata: { result: "published_now", from: post.status } });
    await publishPost(post.id, { tryHeldAccounts: true });
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/calendar");
    return { ok: true as const };
  }

  if (post.status === "DRAFT") {
    const when = futureDate ?? new Date(now + 60 * 60 * 1000);
    await recordApproval(user, post.id);
    await prisma.post.update({ where: { id: post.id }, data: { status: "SCHEDULED", scheduledAt: when, failureReason: null, dismissedAt: null } });
    await schedulePostJob(post.id, when);
    await audit({ actorId: user.id, action: "post.approve", entityType: "post", entityId: post.id, metadata: { result: "scheduled_draft", scheduledAt: when.toISOString() } });
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/calendar");
    return { ok: true as const };
  }

  return { ok: false as const, error: "This post is already on its way." };
}

export async function skipQueuePost(postId: string) {
  const { user, post } = await postContext(postId);
  if (!post) return { ok: false as const, error: "That post is gone." };
  if (post.status === "PUBLISHED" || post.status === "PUBLISHING") {
    return { ok: false as const, error: "That post has already gone out." };
  }
  if (!canDismiss(post.status)) return { ok: false as const, error: "That post can't be dismissed." };
  // Dismiss hides the post from the Queue and keeps it in Post history. The status, schedule and any
  // published targets stay as they are; only pending publish jobs are cancelled.
  await cancelPublish(post.jobId);
  await prisma.post.update({ where: { id: post.id }, data: dismissData(new Date()) });
  await audit({ actorId: user.id, action: "post.skip", entityType: "post", entityId: post.id, metadata: { from: post.status, dismissed: true, scheduledAt: post.scheduledAt?.toISOString() ?? null } });
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/calendar");
  return { ok: true as const };
}

export async function approveQueuePosts(postIds: string[]) {
  const context = await queueScope();
  if ("error" in context) {
    return { ok: false as const, error: context.error, approved: [] as string[], failed: postIds.map((id) => ({ id, error: context.error })) };
  }
  const unique = [...new Set(postIds.filter(Boolean))].slice(0, 200);
  const approved: string[] = [];
  const failed: { id: string; error: string }[] = [];
  for (const id of unique) {
    const result = await guard("approveQueuePost", () => approveQueuePost(id));
    if (result.ok) approved.push(id);
    else failed.push({ id, error: result.error ?? "That post could not be updated." });
  }
  return { ok: failed.length === 0, approved, failed, error: failed[0]?.error };
}

export async function skipQueuePosts(postIds: string[]) {
  const context = await queueScope();
  if ("error" in context) {
    return { ok: false as const, error: context.error, approved: [] as string[], failed: postIds.map((id) => ({ id, error: context.error })) };
  }
  const unique = [...new Set(postIds.filter(Boolean))].slice(0, 200);
  const approved: string[] = [];
  const failed: { id: string; error: string }[] = [];
  for (const id of unique) {
    const result = await guard("skipQueuePost", () => skipQueuePost(id));
    if (result.ok) approved.push(id);
    else failed.push({ id, error: result.error ?? "That post could not be updated." });
  }
  return { ok: failed.length === 0, approved, failed, error: failed[0]?.error };
}

export async function approveAllQueuePosts(network?: string) {
  const context = await queueScope();
  if ("error" in context) {
    return { ok: false as const, error: context.error, approved: [] as string[], failed: [] as { id: string; error: string }[] };
  }
  const posts = await prisma.post.findMany({
    where: {
      workspaceId: { in: context.ids },
      status: { in: ["DRAFT", "SCHEDULED", "FAILED", "PARTIAL"] },
      // Only what the Queue shows. A dismissed post was brought back and scheduled again by this button.
      dismissedAt: null,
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
  return guard("markReminderPosted", () => markReminderPostedInner(targetId, url));
}

async function markReminderPostedInner(targetId: string, url?: string) {
  const user = await requireUser();
  const { memberships } = await resolveWorkspace(user.id);
  const editable = memberships.filter((member) => hasRole(member.role, "EDITOR")).map((member) => member.workspaceId);
  const target = await prisma.postTarget.findFirst({
    where: { id: targetId, post: { workspaceId: { in: editable } } },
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
  const rolled = failed.length === 0 ? "PUBLISHED" : done.length === 0 ? "FAILED" : "PARTIAL";
  const before = await prisma.post.findUnique({ where: { id: target.postId }, select: { status: true } });
  await prisma.post.update({
    where: { id: target.postId },
    data: {
      status: rolled,
      failureReason: failed[0]?.failureReason ?? null,
      publishedAt: new Date(),
      ...((rolled === "FAILED" || rolled === "PARTIAL") && before?.status !== "FAILED" && before?.status !== "PARTIAL"
        ? { failureDismissedAt: null }
        : {}),
    },
  });
  revalidatePath(`/dashboard/posts/${target.postId}`);
  revalidatePath("/dashboard/calendar");
  return { ok: true as const };
}

/** Delete a post that hasn't been handed to Post for Me yet (draft, scheduled or failed). */
export async function deletePost(postId: string) {
  return safeAction("deletePost", async () => {
    const { user, post } = await postContext(postId);
    if (!post) return actionError("NOT_FOUND", "That post is no longer here.", "Refresh the page.");
    const mode = deleteMode(post);
    if (mode === "blocked") {
      return actionError("VALIDATION", "This post was already sent to the networks, so it can't be deleted here.", "Delete it on the network itself.");
    }
    if (mode === "dismiss") {
      // Part of this post is live: keep its history and targets, just take it out of the Queue.
      await cancelPublish(post.jobId);
      await prisma.post.update({ where: { id: post.id }, data: dismissData(new Date()) });
      await audit({ actorId: user.id, action: "post.skip", entityType: "post", entityId: post.id, metadata: { from: post.status, dismissed: true, via: "delete" } });
      revalidatePath("/dashboard");
      revalidatePath("/dashboard/calendar");
      return { ok: true as const, dismissed: true as const };
    }
    await cancelPublish(post.jobId);
    await prisma.post.delete({ where: { id: post.id } });
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/calendar");
    return { ok: true as const };
  });
}

/** Kept for older callers: drafts only. */
export async function deleteDraft(postId: string) {
  return deletePost(postId);
}

/** Replace the video or pictures on an unsent post, keeping its caption, accounts and schedule. */
export async function replacePostMedia(postId: string, mediaIds: string[]) {
  return safeAction("replacePostMedia", async () => {
    const { user, post } = await postContext(postId);
    if (!post) return actionError("NOT_FOUND", "That post is no longer here.", "Refresh the page.");
    const result = await swapPostMedia({ postId: post.id, mediaIds, allowedWorkspaceIds: [post.workspaceId], actorId: user.id });
    if (!result.ok) return actionError("VALIDATION", result.error);
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/calendar");
    revalidatePath("/dashboard/upcoming");
    revalidatePath(`/dashboard/posts/${post.id}`);
    return { ok: true as const };
  });
}
