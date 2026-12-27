import { NextResponse, type NextRequest } from "next/server";

import { consumeRateLimit } from "@/lib/limits";
import { appUrl } from "@/lib/env";
import {
  GOOGLE_STATE_COOKIE,
  GOOGLE_STATE_MAX_AGE,
  buildGoogleAuthUrl,
  encodeOAuthState,
  pkceChallenge,
  randomUrlToken,
  safeNextPath,
} from "@/lib/auth/google-oauth";
import { googleLoginConfig, googleStateCookieOptions } from "@/lib/auth/google-login";

export const dynamic = "force-dynamic";

function loginRedirect(query: string) {
  return NextResponse.redirect(new URL(`/login?${query}`, appUrl()));
}

/** Starts Login with Google: sets a CSRF state + PKCE cookie and sends the browser to Google. */
export async function GET(request: NextRequest) {
  const config = await googleLoginConfig();
  if (!config) return loginRedirect("google=unavailable");

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!(await consumeRateLimit(`google-start:ip:${ip}`, 30, 15 * 60 * 1000))) return loginRedirect("google=rate");

  const state = randomUrlToken(32);
  const verifier = randomUrlToken(48);
  const next = safeNextPath(request.nextUrl.searchParams.get("next"));

  const response = NextResponse.redirect(
    buildGoogleAuthUrl({
      clientId: config.clientId,
      redirectUri: config.redirectUri,
      state,
      challenge: pkceChallenge(verifier),
    }),
  );
  response.cookies.set(
    GOOGLE_STATE_COOKIE,
    encodeOAuthState({ state, verifier, next }),
    googleStateCookieOptions(GOOGLE_STATE_MAX_AGE),
  );
  response.headers.set("Cache-Control", "no-store");
  return response;
}
