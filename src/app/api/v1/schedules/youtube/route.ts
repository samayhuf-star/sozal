import { runYoutubeDecision } from "@/lib/api-youtube-decision";
import { corsPreflight, jsonError, jsonOk, requireApiAuth, workspaceFilter } from "@/lib/api-auth";
import { withApi } from "@/lib/api-error";
import { prisma } from "@/lib/db";
import { feedSlotKey, isAgenticAiTitle, postSlotKey } from "@/lib/youtube/approval";
import { loadSchedule, type ScheduledItem } from "@/lib/youtube/channel";
import { loadDecisions } from "@/lib/youtube/decisions";
import { getYoutubeEpisodes } from "@/lib/youtube/episode-feed";
import { feedItem, postItem, toDecisionView, type VideoItem } from "@/lib/youtube/video-items";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * The YouTube Schedule (read only): shared-feed course episodes plus scheduled Sozal posts with a YouTube target,
 * each with its Samay Approval Gate decision (PENDING, APPROVED or REMOVED). Nothing here can approve or publish.
 */
export const GET = withApi(async (request: Request) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const url = new URL(request.url);
  const filter = workspaceFilter(auth.principal, url.searchParams.get("brandId") ?? url.searchParams.get("workspaceId"));
  if ("error" in filter) return jsonError("forbidden", 403);
  const days = Math.min(60, Math.max(1, Number(url.searchParams.get("days") ?? 30) || 30));
  const decisionFilter = url.searchParams.get("decision")?.toUpperCase();

  const brands = await prisma.workspace.findMany({
    where: filter.ids === null ? undefined : { id: { in: filter.ids } },
    select: { id: true, name: true },
  });
  const names = new Map(brands.map((b) => [b.id, b.name]));
  const withYoutube = (
    await prisma.socialAccount.findMany({
      where: { workspaceId: { in: brands.map((b) => b.id) }, platform: "YOUTUBE", disconnectedAt: null },
      select: { workspaceId: true },
      distinct: ["workspaceId"],
    })
  ).map((row) => row.workspaceId);

  const decisions = await loadDecisions();
  const items: VideoItem[] = [];

  // The shared episode feed is the same for every signed-in user; include it unless the caller asks for posts only.
  const episodes = url.searchParams.get("feed") === "0" ? null : await getYoutubeEpisodes().catch(() => null);
  if (episodes?.ok) {
    for (const slot of episodes.feed.slots) {
      const row = decisions.get(feedSlotKey(slot));
      items.push(feedItem(slot, row ? toDecisionView(row) : null));
    }
  }

  const until = new Date(Date.now() + days * 86_400_000);
  for (const workspaceId of withYoutube) {
    const { upcoming } = await loadSchedule(workspaceId, { until });
    for (const post of upcoming as ScheduledItem[]) {
      if (isAgenticAiTitle(post.title) || isAgenticAiTitle(post.episode ?? "")) continue;
      const row = decisions.get(postSlotKey(post.id));
      items.push(postItem({ ...post, brand: names.get(workspaceId) ?? "Brand" }, row ? toDecisionView(row) : null));
    }
  }
  items.sort((a, b) => (a.publishAt ?? "9999").localeCompare(b.publishAt ?? "9999") || a.kind.localeCompare(b.kind));
  const filtered = decisionFilter ? items.filter((item) => item.decision === decisionFilter) : items;

  return jsonOk({
    days,
    feed: episodes ? (episodes.ok ? { ok: true, fetchedAt: episodes.fetchedAt, stale: episodes.stale } : { ok: false, error: episodes.error }) : { ok: false, skipped: true },
    items: filtered.map((item) => {
        const copy: Partial<VideoItem> = { ...item };
        delete copy.siblingTitles;
        return copy;
      }),
    counts: {
      total: items.length,
      pending: items.filter((i) => i.decision === "PENDING").length,
      approved: items.filter((i) => i.decision === "APPROVED").length,
      removed: items.filter((i) => i.decision === "REMOVED").length,
    },
  });
});

export const OPTIONS = corsPreflight;

/** Bulk YouTube Schedule action; same body as POST /api/v1/schedules/youtube/decision. */
export const PATCH = (request: Request) => runYoutubeDecision(request);
