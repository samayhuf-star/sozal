import { NextResponse } from "next/server";

import { apiError, withApi } from "@/lib/api-error";
import { getCurrentUser } from "@/lib/auth";
import { getYoutubeEpisodes } from "@/lib/youtube/episode-feed";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** The daily YouTube episode schedule, read server-side from home.esamay.live/youtube-schedule/schedule.json. ?refresh=1 bypasses the 5 minute cache. */
export const GET = withApi(async (request: Request) => {
  const user = await getCurrentUser();
  if (!user) return apiError("UNAUTHENTICATED", "Sign in to see the YouTube schedule.");
  const refresh = new URL(request.url).searchParams.get("refresh") === "1";
  return NextResponse.json(await getYoutubeEpisodes({ refresh }), { headers: { "Cache-Control": "private, no-store" } });
});
