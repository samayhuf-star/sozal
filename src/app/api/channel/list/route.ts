import { NextResponse } from "next/server";

import { apiError, withApi } from "@/lib/api-error";
import { getCurrentUser } from "@/lib/auth";
import { channelScope } from "@/lib/youtube/channel-scope";

export const dynamic = "force-dynamic";

/** The YouTube channels of the brands in view (Google-connected and quick-added). Database only, so it is fast. */
export const GET = withApi(async () => {
  const user = await getCurrentUser();
  if (!user) return apiError("UNAUTHENTICATED", "Sign in to see your channels.");
  const scope = await channelScope(user.id);
  if (!scope) return apiError("NOT_FOUND", "No brand selected.");
  return NextResponse.json(
    {
      channels: scope.channels,
      targetWorkspaceId: scope.targetWorkspaceId,
      targetBrandName: scope.memberships.find((member) => member.workspaceId === scope.targetWorkspaceId)?.workspace.name ?? scope.current.workspace.name,
      showBrand: scope.all,
      canManage: scope.canManage(scope.targetWorkspaceId),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
});
