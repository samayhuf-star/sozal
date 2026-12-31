import "server-only";

import { resolveDisconnectedTargets } from "@/lib/account-replacement";
import { prisma } from "@/lib/db";
import { cancelPublish } from "@/lib/jobs/queue";
import { reconnectBlock } from "@/lib/post-queue";
import { platformById } from "@/lib/platforms";
import { publishPost } from "@/lib/publishing";

/**
 * Retry a failed/partial post now. Same steps as retryPost (src/actions/posts.ts) used by the dashboard:
 * remap failed targets off disconnected accounts, refuse when accounts need reconnecting, resend only
 * targets that are not already published. The YouTube Approval Gate still applies inside publishPost.
 */
export async function retryFailedPostById(postId: string): Promise<{ ok: true; status: string } | { ok: false; error: string; status: number }> {
  const post = await prisma.post.findUnique({ where: { id: postId }, select: { id: true, status: true, jobId: true } });
  if (!post) return { ok: false, error: "Post not found.", status: 404 };
  if (post.status !== "FAILED" && post.status !== "PARTIAL") {
    return { ok: false, error: "Only a failed or partially published post can be retried.", status: 409 };
  }
  const resolved = await resolveDisconnectedTargets(post.id);
  if (resolved.removed > 0) {
    const after = await prisma.post.findUnique({ where: { id: post.id }, select: { status: true } });
    if (after?.status === "PUBLISHED") return { ok: true, status: "PUBLISHED" };
  }
  const targets = await prisma.postTarget.findMany({ where: { postId: post.id }, include: { socialAccount: true } });
  const blocked = reconnectBlock(targets, (platform) => platformById(platform)?.label ?? platform);
  if (blocked) return { ok: false, error: blocked, status: 409 };
  const when = new Date();
  await cancelPublish(post.jobId);
  await prisma.post.update({
    where: { id: post.id },
    data: { status: "SCHEDULED", scheduledAt: when, failureReason: null, postformePostId: null, jobId: null, dismissedAt: null, failureDismissedAt: null },
  });
  await prisma.postTarget.updateMany({
    where: { postId: post.id, status: "FAILED" },
    data: { status: "SCHEDULED", failureReason: null },
  });
  await publishPost(post.id, { tryHeldAccounts: true });
  const fresh = await prisma.post.findUnique({ where: { id: post.id }, select: { status: true } });
  return { ok: true, status: fresh?.status ?? "SCHEDULED" };
}
