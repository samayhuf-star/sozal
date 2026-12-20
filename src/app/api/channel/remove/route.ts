import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";

import { disconnectAccount } from "@/actions/accounts";
import { apiError, withApi } from "@/lib/api-error";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { parseChannelKey } from "@/lib/youtube/channel-keys";
import { channelScope } from "@/lib/youtube/channel-scope";

export const dynamic = "force-dynamic";

/**
 * Remove one channel from Sozal. Body: { key }. Only that channel is affected, other channels stay as they are,
 * and nothing is deleted on YouTube. A quick-added channel is forgotten; a Google-connected one is disconnected.
 */
export const POST = withApi(async (request: Request) => {
  const user = await getCurrentUser();
  if (!user) return apiError("UNAUTHENTICATED", "Sign in to remove a channel.");
  const scope = await channelScope(user.id);
  if (!scope) return apiError("NOT_FOUND", "No brand selected.");
  const body = (await request.json().catch(() => ({}))) as { key?: unknown };
  const parsed = typeof body.key === "string" ? parseChannelKey(body.key) : null;
  if (!parsed) return apiError("VALIDATION", "Choose a channel to remove.");
  const item = scope.channels.find((channel) => channel.key === body.key);
  if (!item) return apiError("NOT_FOUND", "That channel was not found.");
  if (!scope.canManage(item.workspaceId)) return apiError("FORBIDDEN", "Only a brand admin can remove channels.");
  if (parsed.kind === "public") {
    await prisma.youtubePublicChannel.deleteMany({ where: { id: parsed.id, workspaceId: item.workspaceId } });
  } else {
    const result = await disconnectAccount(parsed.id, item.workspaceId);
    if (!result.ok) return apiError("UPSTREAM_FAILED", result.error ?? "Could not remove that channel. Try again.");
  }
  revalidatePath("/dashboard", "layout");
  return NextResponse.json({ ok: true, removed: item.key });
});
