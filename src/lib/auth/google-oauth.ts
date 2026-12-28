import { createHash, randomBytes, timingSafeEqual } from "crypto";

/**
 * Login with Google (OpenID Connect authorization-code flow with PKCE).
 *
 * Pure helpers only: no "server-only", no database, no Next.js imports, so the
 * flow rules can be unit tested. The route handlers live in
 * src/app/api/auth/google/{start,callback}.
 *
 * Scopes are deliberately just "openid email profile". Connecting a YouTube
 * channel stays with Post for Me, so signing in never asks for YouTube access.
 */

export const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
export const GOOGLE_LOGIN_SCOPES = "openid email profile";

export const GOOGLE_STATE_COOKIE = "sozal_google_oauth";
export const GOOGLE_STATE_MAX_AGE = 10 * 60;

export const GOOGLE_CALLBACK_PATH = "/api/auth/google/callback";

export type GoogleLoginError =
  | "unavailable"
  | "cancelled"
  | "state"
  | "failed"
  | "unverified"
  | "not_allowed"
  | "suspended"
  | "signups_off"
  | "rate";

export const GOOGLE_LOGIN_ERRORS: Record<GoogleLoginError, string> = {
  unavailable: "Google sign-in is not set up yet. Use the email code instead.",
  cancelled: "Google sign-in was cancelled.",
  state: "Google sign-in expired or could not be verified. Please try again.",
  failed: "Google sign-in did not complete. Please try again.",
  unverified: "Your Google account email is not verified, so it cannot be used to sign in.",
  not_allowed: "Sign-in is limited to authorized accounts.",
  suspended: "This account is suspended.",
  signups_off: "New signups are turned off. Ask an admin for an invite.",
  rate: "Too many sign-in attempts. Wait a few minutes and try again.",
};

export function googleLoginErrorMessage(code: string | undefined | null): string | null {
  if (!code) return null;
  return (GOOGLE_LOGIN_ERRORS as Record<string, string>)[code] ?? GOOGLE_LOGIN_ERRORS.failed;
}

export function googleRedirectUri(baseUrl: string) {
  return `${baseUrl.replace(/\/$/, "")}${GOOGLE_CALLBACK_PATH}`;
}

/** Only same-site relative paths, same rule as the email-code sign-in. */
export function safeNextPath(value: string | null | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/dashboard/today";
  return value;
}

export function randomUrlToken(bytes = 32) {
  return randomBytes(bytes).toString("base64url");
}

export function pkceChallenge(verifier: string) {
  return createHash("sha256").update(verifier).digest("base64url");
}

export type GoogleOAuthState = { state: string; verifier: string; next: string };

export function encodeOAuthState(value: GoogleOAuthState) {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

export function decodeOAuthState(raw: string | undefined | null): GoogleOAuthState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<GoogleOAuthState>;
    if (typeof parsed.state !== "string" || typeof parsed.verifier !== "string") return null;
    if (parsed.state.length < 16 || parsed.verifier.length < 43) return null;
    return { state: parsed.state, verifier: parsed.verifier, next: safeNextPath(parsed.next) };
  } catch {
    return null;
  }
}

export function statesMatch(a: string | null | undefined, b: string | null | undefined) {
  if (!a || !b) return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function buildGoogleAuthUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  challenge: string;
}) {
  const url = new URL(GOOGLE_AUTH_URL);
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", GOOGLE_LOGIN_SCOPES);
  url.searchParams.set("state", input.state);
  url.searchParams.set("code_challenge", input.challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("prompt", "select_account");
  return url.toString();
}

export type GoogleProfile = { sub: string; email: string; emailVerified: boolean; name: string | null };

/** Normalises Google's userinfo response. Returns null when sub or email is missing. */
export function parseGoogleProfile(raw: unknown): GoogleProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  const sub = typeof data.sub === "string" ? data.sub.trim() : "";
  const email = typeof data.email === "string" ? data.email.trim().toLowerCase() : "";
  if (!sub || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  const verified = data.email_verified === true || data.email_verified === "true";
  const name = typeof data.name === "string" && data.name.trim() ? data.name.trim().slice(0, 120) : null;
  return { sub, email, emailVerified: verified, name };
}

export type GoogleAccountDecision =
  | { action: "signin" }
  | { action: "create" }
  | { action: "reject"; error: GoogleLoginError };

/**
 * Same rules as the email-code sign-in: verified email, hard allowlist,
 * suspended accounts blocked, new users only when signups are on.
 */
export function decideGoogleAccount(input: {
  profile: GoogleProfile;
  allowed: boolean;
  existing: { suspendedAt: Date | null } | null;
  signupsEnabled: boolean;
}): GoogleAccountDecision {
  if (!input.profile.emailVerified) return { action: "reject", error: "unverified" };
  if (!input.allowed) return { action: "reject", error: "not_allowed" };
  if (input.existing?.suspendedAt) return { action: "reject", error: "suspended" };
  if (input.existing) return { action: "signin" };
  if (!input.signupsEnabled) return { action: "reject", error: "signups_off" };
  return { action: "create" };
}
