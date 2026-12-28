import { NextResponse, type NextRequest } from "next/server";

import { prisma } from "@/lib/db";
import { appUrl, embedOrigins } from "@/lib/env";
import { isEmailAllowed } from "@/lib/allowlist";
import { signupsEnabled } from "@/lib/settings";
import { consumeRateLimit } from "@/lib/limits";
import { hashValue, newToken, SESSION_DAYS } from "@/lib/auth";
import {
  GOOGLE_STATE_COOKIE,
  GOOGLE_TOKEN_URL,
  GOOGLE_USERINFO_URL,
  decideGoogleAccount,
  decodeOAuthState,
  parseGoogleProfile,
  statesMatch,
  type GoogleLoginError,
} from "@/lib/auth/google-oauth";
import { googleLoginConfig, googleStateCookieOptions } from "@/lib/auth/google-login";

export const dynamic = "force-dynamic";

// Same cookie the email-code and admin password sign-ins set (see setSessionCookie in src/lib/auth.ts).
const SESSION_COOKIE = "postly_session";

function embedCookies() {
  return process.env.NODE_ENV === "production" && embedOrigins().length > 0;
}

function finish(path: string) {
  const response = NextResponse.redirect(new URL(path, appUrl()));
  response.cookies.set(GOOGLE_STATE_COOKIE, "", googleStateCookieOptions(0));
  response.headers.set("Cache-Control", "no-store");
  return response;
}

function fail(error: GoogleLoginError, next?: string) {
  const query = new URLSearchParams({ google: error });
  if (next && next !== "/dashboard/today") query.set("next", next);
  return finish(`/login?${query.toString()}`);
}

async function exchangeCode(input: { code: string; verifier: string; clientId: string; clientSecret: string; redirectUri: string }) {
  const body = new URLSearchParams({
    code: input.code,
    client_id: input.clientId,
    client_secret: input.clientSecret,
    redirect_uri: input.redirectUri,
    grant_type: "authorization_code",
    code_verifier: input.verifier,
  });
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    console.error("[sozal] Google token exchange failed", response.status);
    return null;
  }
  const data = (await response.json()) as { access_token?: string };
  return data.access_token ?? null;
}

async function fetchProfile(accessToken: string) {
  const response = await fetch(GOOGLE_USERINFO_URL, {
    headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    console.error("[sozal] Google userinfo failed", response.status);
    return null;
  }
  return parseGoogleProfile(await response.json());
}

/** Google redirects back here. Verifies state + PKCE, links or creates the user, sets the normal session cookie. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const saved = decodeOAuthState(request.cookies.get(GOOGLE_STATE_COOKIE)?.value);

  if (params.get("error")) {
    return fail(params.get("error") === "access_denied" ? "cancelled" : "failed", saved?.next);
  }

  const config = await googleLoginConfig();
  if (!config) return fail("unavailable");

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!(await consumeRateLimit(`google-callback:ip:${ip}`, 30, 15 * 60 * 1000))) return fail("rate", saved?.next);

  const code = params.get("code");
  if (!saved || !code || !statesMatch(saved.state, params.get("state"))) return fail("state", saved?.next);

  try {
    const accessToken = await exchangeCode({
      code,
      verifier: saved.verifier,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      redirectUri: config.redirectUri,
    });
    if (!accessToken) return fail("failed", saved.next);

    const profile = await fetchProfile(accessToken);
    if (!profile) return fail("failed", saved.next);

    const existing = await prisma.user.findUnique({ where: { email: profile.email } });
    const decision = decideGoogleAccount({
      profile,
      allowed: isEmailAllowed(profile.email),
      existing,
      signupsEnabled: existing ? true : await signupsEnabled(),
    });
    if (decision.action === "reject") return fail(decision.error, saved.next);

    let user = existing;
    if (!user) {
      user = await prisma.user.create({ data: { email: profile.email, name: profile.name } });
    } else if (!user.name && profile.name) {
      user = await prisma.user.update({ where: { id: user.id }, data: { name: profile.name } });
    }

    const token = newToken();
    await prisma.session.create({
      data: {
        userId: user.id,
        tokenHash: hashValue(token),
        expiresAt: new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000),
        userAgent: request.headers.get("user-agent")?.slice(0, 250) ?? null,
      },
    });

    const response = finish(saved.next);
    const embed = embedCookies();
    response.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: embed ? "none" : "lax",
      secure: process.env.NODE_ENV === "production",
      ...(embed ? { partitioned: true } : {}),
      path: "/",
      maxAge: 60 * 60 * 24 * SESSION_DAYS,
    });
    return response;
  } catch (error) {
    console.error("[sozal] Google sign-in failed", error instanceof Error ? error.message : "unknown error");
    return fail("failed", saved.next);
  }
}
