import "server-only";

import { prisma } from "@/lib/db";
import { mayPublish, postSlotKey } from "@/lib/youtube/approval";

/** The publish-time check. A post may send its YouTube targets only when Samay approved it. */
export async function isPostYoutubeApproved(postId: string): Promise<boolean> {
  const row = await prisma.youTubeScheduleDecision.findUnique({ where: { slotKey: postSlotKey(postId) }, select: { decision: true } });
  return mayPublish(row?.decision);
}
