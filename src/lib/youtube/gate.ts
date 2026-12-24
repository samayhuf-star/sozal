import "server-only";

import { prisma } from "@/lib/db";
import { mayPublish, postSlotKey } from "@/lib/youtube/approval";
import { parseTags } from "@/lib/youtube/metadata-rules";

/** The publish-time check. A post may send its YouTube targets only when Samay approved it. */
export async function isPostYoutubeApproved(postId: string): Promise<boolean> {
  const row = await prisma.youTubeScheduleDecision.findUnique({ where: { slotKey: postSlotKey(postId) }, select: { decision: true } });
  return mayPublish(row?.decision);
}

/** Tags and thumbnail saved for this post by Optimize or the Edit form. */
export async function youtubeUploadExtras(postId: string): Promise<{ tags: string[]; thumbnailUrl: string | null }> {
  const row = await prisma.youTubeScheduleDecision.findUnique({ where: { slotKey: postSlotKey(postId) }, select: { youtubeTags: true, thumbnailUrlOverride: true } });
  const thumbnail = row?.thumbnailUrlOverride?.trim() ?? "";
  return { tags: parseTags(row?.youtubeTags), thumbnailUrl: /^https:\/\//i.test(thumbnail) ? thumbnail : null };
}
