import "server-only";

import { prisma } from "@/lib/db";
import { feedSlotKey, isAgenticAiTitle, postSlotKey } from "@/lib/youtube/approval";
import { APPROVAL_WINDOW_DAYS, pendingInWindow } from "@/lib/youtube/approval-window";
import { loadSchedule, type ScheduledItem } from "@/lib/youtube/channel";
import { loadDecisions } from "@/lib/youtube/decisions";
import { getYoutubeEpisodes } from "@/lib/youtube/episode-feed";
import { scoreVideoPost } from "@/lib/youtube/post-score";
import { feedItem, postItem, toDecisionView, type VideoItem } from "@/lib/youtube/video-items";

export type ApprovalItem = VideoItem & { score: number };

/**
 * Every YouTube video due in the next 10 days that Samay has not approved: shared-feed course slots plus Sozal posts
 * that have a YouTube target. Read only. Removed videos are left out. `workspaceIds` null means every brand.
 * `feed: false` leaves the shared feed out (the reminder job).
 */
export async function loadPendingApprovals(now: Date, options: { workspaceIds?: string[] | null; feed?: boolean } = {}): Promise<ApprovalItem[]> {
  const until = new Date(now.getTime() + APPROVAL_WINDOW_DAYS * 86_400_000);
  const decisions = await loadDecisions();

  const items: VideoItem[] = [];
  const episodes = options.feed === false ? null : await getYoutubeEpisodes().catch(() => null);
  if (episodes?.ok) {
    for (const slot of episodes.feed.slots) {
      const row = decisions.get(feedSlotKey(slot));
      items.push(feedItem(slot, row ? toDecisionView(row) : null));
    }
  }

  const accounts = await prisma.socialAccount.findMany({
    where: { platform: "YOUTUBE", disconnectedAt: null, ...(options.workspaceIds ? { workspaceId: { in: options.workspaceIds } } : {}) },
    select: { workspaceId: true, workspace: { select: { name: true } } },
    distinct: ["workspaceId"],
  });
  for (const account of accounts) {
    const { upcoming } = await loadSchedule(account.workspaceId, { until });
    for (const post of upcoming as ScheduledItem[]) {
      if (isAgenticAiTitle(post.title) || isAgenticAiTitle(post.episode ?? "")) continue;
      const row = decisions.get(postSlotKey(post.id));
      items.push(postItem({ ...post, brand: account.workspace.name }, row ? toDecisionView(row) : null));
    }
  }

  return pendingInWindow(items, now).map((item) => ({
    ...item,
    score: scoreVideoPost({ title: item.title, description: item.description, hashtags: item.hashtags, thumbnailUrl: item.thumbnailUrl, customThumbnail: item.customThumbnail, course: item.course }).overall,
  }));
}
