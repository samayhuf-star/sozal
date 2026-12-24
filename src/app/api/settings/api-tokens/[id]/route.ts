import { NextResponse } from "next/server";

import { apiError, withApi } from "@/lib/api-error";
import { getCurrentUser, isSameOriginRequest } from "@/lib/auth";
import { revokeApiToken } from "@/lib/api-tokens";

export const dynamic = "force-dynamic";

/** Revoke one of the signed-in user's tokens. */
export const DELETE = withApi(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  if (!isSameOriginRequest(request)) return apiError("FORBIDDEN", "Cross-site request blocked.");
  const user = await getCurrentUser();
  if (!user) return apiError("UNAUTHENTICATED", "Sign in to revoke an API token.");
  const { id } = await ctx.params;
  const result = await revokeApiToken(user.id, id);
  if (!result.ok) return apiError("NOT_FOUND", result.error);
  return NextResponse.json({ ok: true, apiToken: result.record }, { headers: { "Cache-Control": "private, no-store" } });
});
