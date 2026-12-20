import type { Metadata } from "next";

import { YoutubeScheduleView, type EpisodeMeta } from "@/components/youtube-schedule-view";
import { requireUser, resolveWorkspace, userIsAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { load } from "@/lib/load";
import { feedSlotKey, isAgenticAiTitle, postSlotKey } from "@/lib/youtube/approval";
import { loadSchedule, type ScheduledItem } from "@/lib/youtube/channel";
import { loadDecisions } from "@/lib/youtube/decisions";
import { getYoutubeEpisodes } from "@/lib/youtube/episode-feed";
import { feedItem, postItem, toDecisionView, type VideoItem } from "@/lib/youtube/video-items";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
export const metadata: Metadata = { title: "YouTube Schedule" };

const MAX_DAYS = 30;

export default async function YoutubeSchedulePage() {
  const user = await requireUser();
  const { scope, memberships } = await resolveWorkspace(user.id);
  const names = new Map(memberships.map((member) => [member.workspaceId, member.workspace.name]));

  const episodes = await getYoutubeEpisodes();
  const meta: EpisodeMeta = episodes.ok
    ? { ok: true, note: episodes.feed.note, fetchedAt: episodes.fetchedAt, stale: episodes.stale, warning: episodes.warning, sourceUrl: episodes.sourceUrl, feedUrl: episodes.feedUrl, removedAgenticAi: episodes.feed.removedAgenticAi }
    : { ok: false, error: episodes.error, sourceUrl: episodes.sourceUrl, feedUrl: episodes.feedUrl };

  const decisions = await load("YouTube approvals", async () => {
    const map = await loadDecisions();
    return map;
  });
  const decisionMap = decisions.ok ? decisions.data : new Map();

  const loaded = await load("YouTube schedule", async () => {
    // Brands in the current view that have a connected YouTube channel; if none, every brand the user belongs to.
    const withYoutube = async (ids: string[]) => (await prisma.socialAccount.findMany({
      where: { workspaceId: { in: ids }, platform: "YOUTUBE", disconnectedAt: null },
      select: { workspaceId: true },
      distinct: ["workspaceId"],
    })).map((row) => row.workspaceId);
    let ids = await withYoutube(scope.map((member) => member.workspaceId));
    let widened = false;
    if (ids.length === 0) {
      ids = await withYoutube(memberships.map((member) => member.workspaceId));
      widened = ids.length > 0;
    }
    const until = new Date();
    until.setDate(until.getDate() + MAX_DAYS);
    const removedPostIds = [...decisionMap.values()].filter((row) => row.kind === "post" && row.decision === "REMOVED" && row.postId).map((row) => row.postId as string);
    const posts: Array<ScheduledItem & { brand: string }> = [];
    for (const workspaceId of ids) {
      const { upcoming } = await loadSchedule(workspaceId, { until });
      for (const item of upcoming) posts.push({ ...item, brand: names.get(workspaceId) ?? "Brand" });
      if (removedPostIds.length > 0) {
        const removed = await loadSchedule(workspaceId, { postIds: removedPostIds });
        for (const item of [...removed.upcoming, ...removed.undatedDrafts]) if (!posts.some((p) => p.id === item.id)) posts.push({ ...item, brand: names.get(workspaceId) ?? "Brand" });
      }
    }
    return { posts, widened };
  });

  const items: VideoItem[] = [];
  if (episodes.ok) {
    for (const slot of episodes.feed.slots) {
      const row = decisionMap.get(feedSlotKey(slot));
      items.push(feedItem(slot, row ? toDecisionView(row) : null));
    }
  }
  if (loaded.ok) {
    for (const post of loaded.data.posts) {
      // Agentic AI course episodes never appear on this page.
      if (isAgenticAiTitle(post.title) || isAgenticAiTitle(post.episode ?? "")) continue;
      const row = decisionMap.get(postSlotKey(post.id));
      const withDate = row?.decision === "REMOVED" && !post.scheduledAt && row.previousScheduledAt ? { ...post, scheduledAt: row.previousScheduledAt.toISOString() } : post;
      items.push(postItem(withDate, row ? toDecisionView(row) : null));
    }
  }
  items.sort((a, b) => (a.publishAt ?? "9999").localeCompare(b.publishAt ?? "9999") || a.kind.localeCompare(b.kind));

  return <YoutubeScheduleView episodes={meta} items={items} widened={loaded.ok ? loaded.data.widened : false} nowIso={new Date().toISOString()} canDecide={userIsAdmin(user)} />;
}
