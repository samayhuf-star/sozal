import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";

import { apiError, withApi } from "@/lib/api-error";
import { getCurrentUser } from "@/lib/auth";
import { channelScope } from "@/lib/youtube/channel-scope";
import { addPublicChannel } from "@/lib/youtube/channels";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Quick add: put any public YouTube channel (by @handle, channel id or link) in My Channels without a Google sign-in.
 * Body: { input: string, workspaceId?: string }. Admins of the brand only. Nothing is changed on YouTube.
 */
export const POST = withApi(async (request: Request) => {
  const user = await getCurrentUser();
  if (!user) return apiError("UNAUTHENTICATED", "Sign in to add a channel.");
  const scope = await channelScope(user.id);
  if (!scope) return apiError("NOT_FOUND", "No brand selected.");
  const body = (await request.json().catch(() => ({}))) as { input?: unknown; workspaceId?: unknown };
  if (typeof body.input !== "string") return apiError("VALIDATION", "Enter a YouTube @handle or channel link.");
  const workspaceId = typeof body.workspaceId === "string" && scope.scopeIds.includes(body.workspaceId) ? body.workspaceId : scope.targetWorkspaceId;
  if (!scope.canManage(workspaceId)) return apiError("FORBIDDEN", "Only a brand admin can add channels.");
  const membership = scope.memberships.find((member) => member.workspaceId === workspaceId);
  const result = await addPublicChannel(workspaceId, membership?.workspace.name ?? "", user.id, body.input);
  if (!result.ok) {
    return apiError(result.code === "CONFLICT" ? "VALIDATION" : result.code, result.error);
  }
  revalidatePath("/dashboard", "layout");
  return NextResponse.json({ ok: true, channel: result.channel, alreadyAdded: result.alreadyAdded });
});
