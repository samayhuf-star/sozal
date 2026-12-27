import "server-only";

import { userIsAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { postSlotKey } from "@/lib/youtube/approval";

/**
 * Remember that someone approved this post. The YouTube gate only opens for Samay (an admin): his Approve on the
 * post is the same explicit approval as the one on the YouTube Schedule page, so it is not asked for twice.
 * Returns true when the post has a YouTube target that is still held.
 */
export async function recordApproval(user: { id: string; email: string; platformRole?: string | null }, postId: string): Promise<{ youtubeHeld: boolean }> {
  const now = new Date();
  await prisma.post.update({ where: { id: postId }, data: { approvedAt: now, approvedById: user.id } });
  const youtube = await prisma.postTarget.count({ where: { postId, socialAccount: { platform: "YOUTUBE" }, status: { not: "PUBLISHED" } } });
  if (!youtube) return { youtubeHeld: false };
  const slotKey = postSlotKey(postId);
  if (!userIsAdmin(user)) {
    const row = await prisma.youTubeScheduleDecision.findUnique({ where: { slotKey }, select: { decision: true } });
    return { youtubeHeld: row?.decision !== "APPROVED" };
  }
  const data = { decision: "APPROVED" as const, decidedAt: now, decidedByUserId: user.id };
  await prisma.youTubeScheduleDecision.upsert({ where: { slotKey }, create: { slotKey, kind: "post", postId, ...data }, update: data });
  return { youtubeHeld: false };
}
