import { NextResponse } from "next/server";

import { apiError, withApi } from "@/lib/api-error";
import { getCurrentUser, resolveWorkspace } from "@/lib/auth";
import { writeJson } from "@/lib/autopilot/ai";
import { getChannelData, resolveYoutubeWorkspaceId } from "@/lib/youtube/channel";
import { getChannelPayloadByKey } from "@/lib/youtube/channels";
import { fallbackInsights, sanitizeInsights, sortVideos, summarizeVideos, type ChannelVideo, type Insights } from "@/lib/youtube/channel-core";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const AI_TIMEOUT_MS = 75_000;

function line(video: ChannelVideo) {
  return `- id=${video.id} | ${video.isShort ? "Short" : "Video"} | ${video.visibility} | "${video.title.replace(/"/g, "'").slice(0, 90)}" | views ${video.views}, likes ${video.likes}, comments ${video.comments}`;
}

function buildPrompt(videos: ChannelVideo[], subset: boolean) {
  const s = summarizeVideos(videos);
  const ranked = sortVideos(videos, "views-desc");
  const top = ranked.slice(0, 8);
  const bottom = ranked.length > 16 ? ranked.slice(-8) : ranked.slice(8);
  return [
    "You are a YouTube growth analyst. Analyze this channel data and answer ONLY with JSON.",
    `Scope: ${subset ? `${videos.length} videos selected by the creator` : "the whole channel"}.`,
    `Totals: ${s.totalVideos} videos, ${s.totalViews} views, ${s.totalLikes} likes, ${s.totalComments} comments.`,
    `Shorts: ${s.shortsCount} (avg ${s.avgShortViews} views). Long-form: ${s.longCount} (avg ${s.avgLongViews} views).`,
    "Top performers:",
    ...top.map(line),
    bottom.length ? "Weakest performers:" : "",
    ...bottom.map(line),
    'Return JSON exactly like: {"summary": string, "doingGood": [{"title": string, "reason": string, "videoId": string}], "doingBad": [{"title": string, "reason": string, "videoId": string}], "nextSteps": [{"action": string, "impact": string, "priority": "high"|"medium"|"low"}]}.',
    "Use at most 4 items per list. Be concrete and reference the numbers. videoId must be one of the ids above.",
  ]
    .filter(Boolean)
    .join("\n");
}

/** On-demand AI analysis of the channel (or selected videos). Falls back to deterministic insights. */
export const POST = withApi(async (request: Request) => {
  const user = await getCurrentUser();
  if (!user) return apiError("UNAUTHENTICATED", "Sign in to analyze your channel.");
  const { current, scope } = await resolveWorkspace(user.id);
  if (!current) return apiError("NOT_FOUND", "No brand selected.");
  const workspaceId = (await resolveYoutubeWorkspaceId(scope.map((m) => m.workspaceId))) ?? current.workspaceId;

  const body = (await request.json().catch(() => ({}))) as { videoIds?: unknown; channel?: unknown };
  const videoIds = Array.isArray(body.videoIds) ? body.videoIds.filter((id): id is string => typeof id === "string").slice(0, 500) : [];

  const data = typeof body.channel === "string" && body.channel ? await getChannelPayloadByKey(body.channel, scope.map((m) => m.workspaceId)) : await getChannelData(workspaceId);
  if (!data || !data.connected) return apiError("NOT_FOUND", "Connect a YouTube channel first.");
  const wanted = new Set(videoIds);
  const subset = wanted.size > 0;
  const videos = subset ? data.videos.filter((video) => wanted.has(video.id)) : data.videos;
  if (videos.length === 0) return apiError("VALIDATION", "None of the selected videos were found.");

  const valid = new Set(videos.map((video) => video.id));
  let insights: Insights | null = null;
  let source: "ai" | "fallback" = "fallback";
  try {
    const raw = await Promise.race([
      writeJson<unknown>(buildPrompt(videos, subset)),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("AI timed out")), AI_TIMEOUT_MS)),
    ]);
    insights = sanitizeInsights(raw, valid);
    if (insights) source = "ai";
  } catch (error) {
    console.warn("[sozal] channel insights fell back:", error instanceof Error ? error.message : error);
  }
  return NextResponse.json({ ...(insights ?? fallbackInsights(videos)), source, analyzed: videos.length, scope: subset ? "selected" : "channel" });
});
