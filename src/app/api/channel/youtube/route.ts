import { NextResponse } from "next/server";

import { apiError, withApi } from "@/lib/api-error";
import { getCurrentUser, resolveWorkspace } from "@/lib/auth";
import { getChannelData, resolveYoutubeWorkspaceId, type ChannelResult } from "@/lib/youtube/channel";
import { loadChannelTrends } from "@/lib/youtube/channel-history";
import { getChannelPayloadByKey } from "@/lib/youtube/channels";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

async function reply(data: ChannelResult) {
  const body = data.connected ? { ...data, trends: await loadChannelTrends(data) } : data;
  return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
}

/**
 * The signed-in brand's YouTube channel hub data. `?refresh=1` re-syncs instead of using the 15 minute cache.
 * `?channel=acct:<id>|pub:<id>` picks one of the added channels (only that channel is synced); without it the default channel is used.
 */
export const GET = withApi(async (request: Request) => {
  const user = await getCurrentUser();
  if (!user) return apiError("UNAUTHENTICATED", "Sign in to see your channel.");
  const { current, scope } = await resolveWorkspace(user.id);
  if (!current) return apiError("NOT_FOUND", "No brand selected.");
  const workspaceId = (await resolveYoutubeWorkspaceId(scope.map((m) => m.workspaceId))) ?? current.workspaceId;
  const params = new URL(request.url).searchParams;
  const refresh = params.get("refresh") === "1";
  const channel = params.get("channel");
  if (channel) {
    const picked = await getChannelPayloadByKey(channel, scope.map((m) => m.workspaceId), { refresh });
    if (!picked) return apiError("NOT_FOUND", "That channel is not available. Pick another one from My Channels.");
    return reply(picked);
  }
  const data = await getChannelData(workspaceId, { refresh });
  return reply(data);
});
