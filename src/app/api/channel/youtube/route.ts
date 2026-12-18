import { NextResponse } from "next/server";

import { apiError, withApi } from "@/lib/api-error";
import { getCurrentUser, resolveWorkspace } from "@/lib/auth";
import { getChannelData, resolveYoutubeWorkspaceId } from "@/lib/youtube/channel";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** The signed-in brand's YouTube channel hub data. `?refresh=1` re-syncs instead of using the 15 minute cache. */
export const GET = withApi(async (request: Request) => {
  const user = await getCurrentUser();
  if (!user) return apiError("UNAUTHENTICATED", "Sign in to see your channel.");
  const { current, scope } = await resolveWorkspace(user.id);
  if (!current) return apiError("NOT_FOUND", "No brand selected.");
  const workspaceId = (await resolveYoutubeWorkspaceId(scope.map((m) => m.workspaceId))) ?? current.workspaceId;
  const refresh = new URL(request.url).searchParams.get("refresh") === "1";
  const data = await getChannelData(workspaceId, { refresh });
  return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
});
