import assert from "node:assert/strict";
import { test } from "node:test";

import {
  GOOGLE_LOGIN_SCOPES,
  buildGoogleAuthUrl,
  decideGoogleAccount,
  decodeOAuthState,
  encodeOAuthState,
  googleLoginErrorMessage,
  googleRedirectUri,
  parseGoogleProfile,
  pkceChallenge,
  randomUrlToken,
  safeNextPath,
  statesMatch,
} from "./google-oauth";

test("redirect URI is the callback on the app origin", () => {
  assert.equal(googleRedirectUri("https://sozal.pro"), "https://sozal.pro/api/auth/google/callback");
  assert.equal(googleRedirectUri("https://sozal.pro/"), "https://sozal.pro/api/auth/google/callback");
});

test("login scopes are only openid email profile (no YouTube access)", () => {
  assert.equal(GOOGLE_LOGIN_SCOPES, "openid email profile");
});

test("auth URL carries state, PKCE S256 and the redirect URI", () => {
  const verifier = randomUrlToken(48);
  const url = new URL(
    buildGoogleAuthUrl({
      clientId: "client-123",
      redirectUri: "https://sozal.pro/api/auth/google/callback",
      state: "state-abc",
      challenge: pkceChallenge(verifier),
    }),
  );
  assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(url.searchParams.get("client_id"), "client-123");
  assert.equal(url.searchParams.get("redirect_uri"), "https://sozal.pro/api/auth/google/callback");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("scope"), "openid email profile");
  assert.equal(url.searchParams.get("state"), "state-abc");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("code_challenge"), pkceChallenge(verifier));
});

test("PKCE challenge matches the RFC 7636 test vector", () => {
  assert.equal(pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
});

test("state cookie round-trips and rejects junk", () => {
  const value = { state: randomUrlToken(), verifier: randomUrlToken(48), next: "/dashboard/posts" };
  assert.deepEqual(decodeOAuthState(encodeOAuthState(value)), value);
  assert.equal(decodeOAuthState(undefined), null);
  assert.equal(decodeOAuthState("not-base64-json"), null);
  assert.equal(decodeOAuthState(encodeOAuthState({ state: "short", verifier: value.verifier, next: "/" })), null);
});

test("state cookie next path is forced to a same-site path", () => {
  const decoded = decodeOAuthState(encodeOAuthState({ state: randomUrlToken(), verifier: randomUrlToken(48), next: "//evil.example" }));
  assert.equal(decoded?.next, "/dashboard/today");
});

test("state comparison", () => {
  assert.equal(statesMatch("abc", "abc"), true);
  assert.equal(statesMatch("abc", "abd"), false);
  assert.equal(statesMatch("abc", "abcd"), false);
  assert.equal(statesMatch(null, "abc"), false);
  assert.equal(statesMatch("", ""), false);
});

test("safeNextPath only allows relative paths", () => {
  assert.equal(safeNextPath("/dashboard/calendar"), "/dashboard/calendar");
  assert.equal(safeNextPath("https://evil.example"), "/dashboard/today");
  assert.equal(safeNextPath("//evil.example"), "/dashboard/today");
  assert.equal(safeNextPath("/\\evil.example"), "/dashboard/today");
  assert.equal(safeNextPath(undefined), "/dashboard/today");
});

test("profile parsing normalises email and verified flag", () => {
  assert.deepEqual(parseGoogleProfile({ sub: "1", email: " Samay@Krosz.com ", email_verified: true, name: "Samay" }), {
    sub: "1",
    email: "samay@krosz.com",
    emailVerified: true,
    name: "Samay",
  });
  assert.equal(parseGoogleProfile({ sub: "1", email: "a@b.com", email_verified: "true" })?.emailVerified, true);
  assert.equal(parseGoogleProfile({ sub: "1", email: "a@b.com", email_verified: false })?.emailVerified, false);
  assert.equal(parseGoogleProfile({ sub: "1" }), null);
  assert.equal(parseGoogleProfile({ email: "a@b.com" }), null);
  assert.equal(parseGoogleProfile(null), null);
});

const verified = { sub: "1", email: "samay@krosz.com", emailVerified: true, name: null };

test("existing allowed user signs in", () => {
  assert.deepEqual(decideGoogleAccount({ profile: verified, allowed: true, existing: { suspendedAt: null }, signupsEnabled: false }), { action: "signin" });
});

test("unverified Google email is rejected", () => {
  assert.deepEqual(
    decideGoogleAccount({ profile: { ...verified, emailVerified: false }, allowed: true, existing: { suspendedAt: null }, signupsEnabled: true }),
    { action: "reject", error: "unverified" },
  );
});

test("email outside the allowlist is rejected", () => {
  assert.deepEqual(decideGoogleAccount({ profile: verified, allowed: false, existing: null, signupsEnabled: true }), { action: "reject", error: "not_allowed" });
});

test("suspended user is rejected", () => {
  assert.deepEqual(
    decideGoogleAccount({ profile: verified, allowed: true, existing: { suspendedAt: new Date() }, signupsEnabled: true }),
    { action: "reject", error: "suspended" },
  );
});

test("new user only when signups are on", () => {
  assert.deepEqual(decideGoogleAccount({ profile: verified, allowed: true, existing: null, signupsEnabled: true }), { action: "create" });
  assert.deepEqual(decideGoogleAccount({ profile: verified, allowed: true, existing: null, signupsEnabled: false }), { action: "reject", error: "signups_off" });
});

test("error codes map to messages", () => {
  assert.equal(googleLoginErrorMessage(undefined), null);
  assert.match(googleLoginErrorMessage("not_allowed") ?? "", /authorized/);
  assert.match(googleLoginErrorMessage("whatever") ?? "", /did not complete/);
});
