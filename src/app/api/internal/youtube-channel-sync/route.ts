import { NextResponse } from "next/server";

import { withApi } from "@/lib/api-error";
import { prisma } from "@/lib/db";
import { tokenOk } from "@/lib/provision";
import { getChannelData } from "@/lib/youtube/channel";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Server-side cron target (host cron, daily 07:00 UTC = 1:00 PM BDT): re-runs the exact My Channel
 * "Sync now" sync (getChannelData with refresh) for every brand with a connected YouTube account.
 * Plain YouTube/Post for Me reads only: never calls AI Insights, so it uses zero AI credits.
 * Guarded by the same internal bearer token as the other /api/internal routes.
 */
async function handle(request: Request) {
  if (!(await tokenOk(request.headers.get("authorization")))) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const accounts = await prisma.socialAccount.findMany({
    where: { platform: "YOUTUBE", disconnectedAt: null, postformeAccountId: { not: null } },
    orderBy: { connectedAt: "desc" },
    select: { workspaceId: true },
  });
  const workspaceIds = [...new Set(accounts.map((account) => account.workspaceId))];
  const results = [];
  let failures = 0;
  for (const workspaceId of workspaceIds) {
    try {
      const data = await getChannelData(workspaceId, { refresh: true });
      if (!data.connected) {
        results.push({ workspaceId, connected: false });
        continue;
      }
      results.push({
        workspaceId,
        connected: true,
        channel: data.account.displayName,
        syncedAt: data.syncedAt,
        subscribers: data.channel.subscribers,
        totalViews: data.channel.publicViews ?? data.kpis.totalViews,
        totalVideos: data.kpis.totalVideos,
        shorts: data.kpis.shortsCount,
        playlists: data.kpis.playlistCount,
        engagement: data.kpis.totalLikes + data.kpis.totalComments,
        videosLoaded: data.videos.length,
      });
    } catch (error) {
      failures++;
      results.push({ workspaceId, connected: null, error: error instanceof Error ? error.message : String(error) });
    }
  }
  console.info("[sozal] youtube channel cron sync", { workspaces: workspaceIds.length, failures });
  return NextResponse.json({ ok: failures === 0, ai: false, workspaces: workspaceIds.length, results }, { status: failures === 0 ? 200 : 500 });
}

export const GET = withApi(handle);
export const POST = withApi(handle);
