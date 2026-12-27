import { NextResponse } from "next/server";
import { z } from "zod";

import { apiError, withApi } from "@/lib/api-error";
import { getCurrentUser, isSameOriginRequest } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getChannelPayloadByKey } from "@/lib/youtube/channels";
import { channelScope } from "@/lib/youtube/channel-scope";
import { startSharing, stopSharing } from "@/lib/youtube/share";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

async function find(userId: string, key: string | null) {
  const scope = await channelScope(userId);
  const item = scope?.channels.find((channel) => channel.key === key);
  return scope && item ? { scope, item } : null;
}

/** Is link sharing on for this channel's brand? */
export const GET = withApi(async (request: Request) => {
  const user = await getCurrentUser();
  if (!user) return apiError("UNAUTHENTICATED", "Sign in first.");
  const found = await find(user.id, new URL(request.url).searchParams.get("channel"));
  if (!found) return apiError("NOT_FOUND", "That channel was not found.");
  const brand = await prisma.workspace.findUnique({ where: { id: found.item.workspaceId }, select: { name: true, shareVideosChannelId: true } });
  return NextResponse.json({ on: Boolean(brand?.shareVideosChannelId), brand: brand?.name ?? "", canManage: found.scope.canManage(found.item.workspaceId) }, { headers: { "Cache-Control": "private, no-store" } });
});

/** Turn link sharing of new long videos on or off. Body: { channel, on }. */
export const POST = withApi(async (request: Request) => {
  if (!isSameOriginRequest(request)) return apiError("FORBIDDEN", "Cross-site request blocked.");
  const user = await getCurrentUser();
  if (!user) return apiError("UNAUTHENTICATED", "Sign in first.");
  const body = z.object({ channel: z.string().max(80), on: z.boolean() }).parse(await request.json());
  const found = await find(user.id, body.channel);
  if (!found) return apiError("NOT_FOUND", "That channel was not found.");
  if (!found.scope.canManage(found.item.workspaceId)) return apiError("FORBIDDEN", "Only a brand admin can change this.");
  if (!body.on) {
    await stopSharing(found.item.workspaceId);
    return NextResponse.json({ on: false });
  }
  const payload = await getChannelPayloadByKey(body.channel, [found.item.workspaceId]);
  const channelId = payload?.connected ? payload.channelId : null;
  if (!channelId || !/^UC[\w-]{22}$/.test(channelId)) return apiError("UPSTREAM_FAILED", "Could not read this channel's id from YouTube. Try again in a minute.");
  await startSharing(found.item.workspaceId, channelId);
  return NextResponse.json({ on: true });
});
