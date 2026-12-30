import type { Metadata } from "next";

import { YoutubeScheduleView, type EpisodeMeta } from "@/components/youtube-schedule-view";
import { requireUser, resolveWorkspace, userIsAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { load } from "@/lib/load";
import { feedSlotKey, isAgenticAiTitle, postSlotKey } from "@/lib/youtube/approval";
import { loadSchedule, type ScheduledItem } from "@/lib/youtube/channel";
import { applyAction, loadDecisions } from "@/lib/youtube/decisions";
import { TARGET_SCORE } from "@/lib/youtube/optimizer";
import { scoreVideoPost } from "@/lib/youtube/post-score";
import { getYoutubeEpisodes } from "@/lib/youtube/episode-feed";
import { withThumbnailAnalysis } from "@/lib/youtube/thumbnail-fetch";
import { similarPerformanceFor, type PastVideo } from "@/lib/youtube/score-context";
import { feedItem, postItem, toDecisionView, withSiblingTitles, type VideoItem } from "@/lib/youtube/video-items";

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
  let decisionMap = decisions.ok ? decisions.data : new Map();

  const loadPostsView = () => load("YouTube schedule", async () => {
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
  let loaded = await loadPostsView();

  const buildItems = () => {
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
  return items;
  };
  // Real data for the score: owner ratings on the Sozal posts, and views/likes of past published
  // YouTube videos in these brands. Nothing is filled in when the data does not exist.
  const history = await load("YouTube history", async () => {
    const workspaceIds = memberships.map((member) => member.workspaceId);
    const rows = await prisma.postTarget.findMany({
      where: { status: "PUBLISHED", views: { not: null }, socialAccount: { platform: "YOUTUBE", workspaceId: { in: workspaceIds } } },
      select: { views: true, likes: true, post: { select: { title: true, caption: true } } },
      take: 500,
      orderBy: { metricsSyncedAt: "desc" },
    });
    return rows.map((row): PastVideo => ({ title: row.post.title || row.post.caption.split("\n")[0] || "", views: row.views ?? 0, likes: row.likes }));
  });
  const withScoreContext = async (list: VideoItem[]) => {
    const postIds = list.filter((item) => item.kind === "post").map((item) => item.key.slice("post:".length));
    const ratings = postIds.length
      ? new Map((await prisma.post.findMany({ where: { id: { in: postIds } }, select: { id: true, ownerRating: true } })).map((row) => [postSlotKey(row.id), row.ownerRating]))
      : new Map<string, number | null>();
    const past = history.ok ? history.data : [];
    return list.map((item) => ({ ...item, ownerRating: ratings.get(item.key) ?? null, similarPerformance: similarPerformanceFor(item.title, past) }));
  };
  const prepare = async (list: VideoItem[]) => withScoreContext(withSiblingTitles(await withThumbnailAnalysis(list)));
  let items = await prepare(buildItems());

  // Auto-optimize: every Sozal post that was never optimized and scores under the target gets fixed once, then saved.
  // Only for Samay (the approver), and never for removed videos or posts already handed to the publisher.
  // Never for plan feed slots: reading the feed must not write anything. The Optimize button still works on them.
  if (userIsAdmin(user) && decisions.ok) {
    const todo = items
      .filter((item) => item.kind === "post" && item.decision !== "REMOVED" && !item.optimize && ["Draft", "Scheduled in Sozal"].includes(item.sourceStatus))
      .filter((item) => scoreVideoPost(item).overall < TARGET_SCORE)
      .map((item) => item.key)
      .slice(0, 60);
    if (todo.length > 0) {
      const results = await applyAction(user.id, { action: "optimize", keys: todo }, { auto: true }).catch(() => []);
      if (results.some((result) => result.ok)) {
        decisionMap = await loadDecisions();
        if (results.some((result) => result.ok && result.key.startsWith("post:"))) loaded = await loadPostsView();
        items = await prepare(buildItems());
      }
    }
  }

  return <YoutubeScheduleView episodes={meta} items={items} widened={loaded.ok ? loaded.data.widened : false} nowIso={new Date().toISOString()} canDecide={userIsAdmin(user)} />;
}
