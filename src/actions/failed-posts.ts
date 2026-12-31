"use server";

import { revalidatePath } from "next/cache";

import { deletePost, retryPost } from "@/actions/posts";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { cancelPublish } from "@/lib/jobs/queue";
import { failedScope, listFailedPosts, undismissedFailedWhere } from "@/lib/failed-posts";
import { sendCheckedTargets } from "@/lib/checked-send";
import { recordApproval } from "@/lib/post-approval";
import { schedulePostJob } from "@/lib/publishing";
import { zonedInputToUtc } from "@/lib/time";

function refresh() {
  revalidatePath("/dashboard", "layout");
  revalidatePath("/dashboard/calendar");
  revalidatePath("/dashboard/upcoming");
  revalidatePath("/dashboard/history");
}

function message(error: unknown) {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) return String((error as { message: unknown }).message);
  return "Something went wrong.";
}

/** List failed/partial posts of the last 7 days for the current brand tab (or all brands). */
export async function getFailedPosts(options: { includeDismissed?: boolean } = {}) {
  const user = await requireUser();
  const scope = await failedScope(user.id);
  const result = await listFailedPosts(scope, { includeDismissed: Boolean(options.includeDismissed) });
  return { ok: true as const, ...result, canEditAny: scope.editableIds.length > 0 };
}

async function editableFailedPost(postId: string) {
  const user = await requireUser();
  const scope = await failedScope(user.id);
  const post = await prisma.post.findFirst({
    where: { id: String(postId), workspaceId: { in: scope.editableIds } },
  });
  return { user, scope, post };
}

/** Hide one failed post from the banner and review list (persistent, across refreshes and devices). */
export async function dismissFailedPost(postId: string) {
  const { user, post } = await editableFailedPost(postId);
  if (!post) return { ok: false as const, error: "Post not found, or you have view-only access to this brand." };
  if (post.status !== "FAILED" && post.status !== "PARTIAL") return { ok: false as const, error: "Only a failed post can be dismissed here." };
  await prisma.post.update({ where: { id: post.id }, data: { failureDismissedAt: new Date() } });
  await audit({ actorId: user.id, action: "post.failure_dismiss", entityType: "post", entityId: post.id, metadata: { status: post.status } });
  refresh();
  return { ok: true as const };
}

/** Bring a dismissed failure back into the banner and review list. */
export async function restoreFailedPost(postId: string) {
  const { post } = await editableFailedPost(postId);
  if (!post) return { ok: false as const, error: "Post not found, or you have view-only access to this brand." };
  await prisma.post.update({ where: { id: post.id }, data: { failureDismissedAt: null } });
  refresh();
  return { ok: true as const };
}

/** Dismiss every undismissed failure the banner counts in the current scope. Posts themselves are untouched. */
export async function dismissAllFailedPosts() {
  const user = await requireUser();
  const scope = await failedScope(user.id);
  const ids = scope.scopeIds.filter((id) => scope.editableIds.includes(id));
  if (ids.length === 0) return { ok: false as const, error: "You have view-only access to this brand." };
  const updated = await prisma.post.updateMany({ where: undismissedFailedWhere(ids), data: { failureDismissedAt: new Date() } });
  await audit({ actorId: user.id, action: "post.failure_dismiss_all", entityType: "post", entityId: null, metadata: { count: updated.count, workspaces: ids } });
  refresh();
  return { ok: true as const, count: updated.count };
}

/** Retry a failed post now. Reuses retryPost, which only resends targets that are not already published. */
export async function retryFailedPost(postId: string) {
  const { user, post } = await editableFailedPost(postId);
  if (!post) return { ok: false as const, error: "Post not found, or you have view-only access to this brand." };
  if (post.status !== "FAILED" && post.status !== "PARTIAL") return { ok: false as const, error: "Only a failed post can be retried." };
  // Sending it again is an approval. Without this a video held for approval was held again, while the page said it was sent.
  const { youtubeHeld } = await recordApproval(user, post.id);
  if (youtubeHeld && !(await prisma.postTarget.count({ where: { postId: post.id, status: "FAILED", socialAccount: { platform: { not: "YOUTUBE" } } } }))) {
    return { ok: false as const, error: "Only Samay can approve YouTube videos, so this one was not sent." };
  }
  const result = await retryPost(post.id);
  // Also when nothing was sent: the page must show the new reason, on a post that was hidden before too.
  await prisma.post.update({ where: { id: post.id }, data: { failureDismissedAt: null } });
  refresh();
  if (!result.ok) return { ok: false as const, error: message(result.error) };
  return { ok: true as const };
}

/** "I checked, it is not there. Send it": sends to the held accounts the person picked, and no others. */
export async function sendCheckedAccounts(postId: string, input: { targetIds: string[]; attemptAt: string }) {
  const { user, post } = await editableFailedPost(postId);
  if (!post) return { ok: false as const, error: "Post not found, or you have view-only access to this brand." };
  const targetIds = Array.isArray(input?.targetIds) ? input.targetIds.map(String) : [];
  const result = await sendCheckedTargets({ postId: post.id, targetIds, attemptAt: String(input?.attemptAt ?? ""), actorId: user.id });
  revalidatePath(`/dashboard/posts/${post.id}`);
  refresh();
  return result;
}

/** Retry every undismissed failed post in the current scope. Reports per-post errors (e.g. account needs reconnecting). */
export async function retryAllFailedPosts() {
  const user = await requireUser();
  const scope = await failedScope(user.id);
  const ids = scope.scopeIds.filter((id) => scope.editableIds.includes(id));
  if (ids.length === 0) return { ok: false as const, error: "You have view-only access to this brand.", retried: 0, failed: [] as { id: string; error: string }[] };
  const posts = await prisma.post.findMany({ where: undismissedFailedWhere(ids), select: { id: true }, take: 100 });
  let retried = 0;
  const failed: { id: string; error: string }[] = [];
  for (const post of posts) {
    const result = await retryFailedPost(post.id);
    if (result.ok) retried += 1;
    else failed.push({ id: post.id, error: result.error });
  }
  refresh();
  return { ok: failed.length === 0, retried, failed, error: failed[0]?.error };
}

export type RescheduleChoice = { preset: "1h" | "tomorrow" } | { local: string };

/** Reschedule a failed post: +1 hour, tomorrow (same clock time, in the post's timezone), or a custom wall time. */
export async function rescheduleFailedPost(postId: string, choice: RescheduleChoice) {
  const { user, post } = await editableFailedPost(postId);
  if (!post) return { ok: false as const, error: "Post not found, or you have view-only access to this brand." };
  if (post.status !== "FAILED" && post.status !== "PARTIAL") return { ok: false as const, error: "Only a failed post can be rescheduled here." };
  let when: Date;
  if ("preset" in choice && choice.preset === "1h") when = new Date(Date.now() + 60 * 60_000);
  else if ("preset" in choice && choice.preset === "tomorrow") when = new Date(Date.now() + 24 * 60 * 60_000);
  else if ("local" in choice && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(choice.local)) {
    when = zonedInputToUtc(choice.local.slice(0, 16), post.timezone || "Asia/Dhaka");
  } else return { ok: false as const, error: "Pick a date and time." };
  if (Number.isNaN(when.getTime())) return { ok: false as const, error: "That date is not valid." };
  if (when.getTime() < Date.now() + 30_000) return { ok: false as const, error: "Pick a time at least a minute ahead." };

  await cancelPublish(post.jobId);
  await prisma.post.update({
    where: { id: post.id },
    data: {
      status: "SCHEDULED",
      scheduledAt: when,
      failureReason: null,
      // publishPost skips posts that still carry a Post for Me id.
      postformePostId: null,
      jobId: null,
      dismissedAt: null,
      failureDismissedAt: null,
    },
  });
  // Only failed/pending accounts go again; targets that already published stay as they are.
  await prisma.postTarget.updateMany({
    where: { postId: post.id, status: { in: ["FAILED", "PENDING"] } },
    data: { status: "SCHEDULED", failureReason: null },
  });
  await recordApproval(user, post.id);
  await schedulePostJob(post.id, when);
  await audit({ actorId: user.id, action: "post.failure_reschedule", entityType: "post", entityId: post.id, metadata: { from: post.status, scheduledAt: when.toISOString() } });
  refresh();
  return { ok: true as const, scheduledAt: when.toISOString() };
}

/**
 * Move a failed post back to drafts so it can be fixed in the composer.
 * PARTIAL posts are already live on some accounts and can't be edited safely, so they are refused.
 */
export async function moveFailedPostToDraft(postId: string) {
  const { user, post } = await editableFailedPost(postId);
  if (!post) return { ok: false as const, error: "Post not found, or you have view-only access to this brand." };
  if (post.status === "PARTIAL") {
    return { ok: false as const, error: "Part of this post is already live, so it can't be edited. Retry or reschedule to resend only the failed accounts." };
  }
  if (post.status !== "FAILED") return { ok: false as const, error: "Only a failed post can be moved to drafts here." };
  await cancelPublish(post.jobId);
  await prisma.post.update({
    where: { id: post.id },
    data: { status: "DRAFT", failureReason: null, postformePostId: null, jobId: null, dismissedAt: null, failureDismissedAt: null, approvedAt: null },
  });
  await prisma.postTarget.updateMany({ where: { postId: post.id, status: "FAILED" }, data: { status: "PENDING", failureReason: null } });
  await audit({ actorId: user.id, action: "post.failure_to_draft", entityType: "post", entityId: post.id, metadata: {} });
  refresh();
  return { ok: true as const, editUrl: `/dashboard/compose/${post.id}` };
}

/**
 * Delete a failed post (existing deletePost rules): posts never sent are deleted; a PARTIAL post
 * (partly live) is kept in Post history, removed from the Queue, and its failure is dismissed.
 */
export async function deleteFailedPost(postId: string) {
  const { post } = await editableFailedPost(postId);
  if (!post) return { ok: false as const, error: "Post not found, or you have view-only access to this brand." };
  if (post.status !== "FAILED" && post.status !== "PARTIAL") return { ok: false as const, error: "Only a failed post can be deleted here." };
  const result = await deletePost(post.id);
  if (!result.ok) return { ok: false as const, error: message(result.error) };
  const dismissed = "dismissed" in result && Boolean(result.dismissed);
  if (dismissed) {
    await prisma.post.updateMany({ where: { id: post.id }, data: { failureDismissedAt: new Date() } });
  }
  refresh();
  return { ok: true as const, dismissed };
}
