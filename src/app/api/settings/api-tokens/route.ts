import { NextResponse } from "next/server";

import { apiError, withApi } from "@/lib/api-error";
import { getCurrentUser, isSameOriginRequest } from "@/lib/auth";
import { createApiToken, listApiTokens } from "@/lib/api-tokens";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

/** The signed-in user's API tokens. Never returns the hash or the raw token. */
export const GET = withApi(async () => {
  const user = await getCurrentUser();
  if (!user) return apiError("UNAUTHENTICATED", "Sign in to see your API tokens.");
  return NextResponse.json({ ok: true, tokens: await listApiTokens(user.id) }, { headers: NO_STORE });
});

/** Create a token. The plaintext token is returned once, here, and never again. */
export const POST = withApi(async (request: Request) => {
  if (!isSameOriginRequest(request)) return apiError("FORBIDDEN", "Cross-site request blocked.");
  const user = await getCurrentUser();
  if (!user) return apiError("UNAUTHENTICATED", "Sign in to create an API token.");
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("VALIDATION", "Send the token details as JSON.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return apiError("VALIDATION", "Send the token details as a JSON object.");
  const result = await createApiToken(user.id, body as Record<string, unknown>);
  if (!result.ok) return apiError(result.status === 403 ? "FORBIDDEN" : "VALIDATION", result.error);
  return NextResponse.json({ ok: true, token: result.token, apiToken: result.record }, { status: 201, headers: NO_STORE });
});
