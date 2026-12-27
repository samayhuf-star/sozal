import "server-only";

import { appUrl, env } from "@/lib/env";
import { loadSettings } from "@/lib/settings";
import { googleRedirectUri } from "@/lib/auth/google-oauth";

/** Google OAuth client, from Admin > Integrations (AppSetting) first, then the environment. */
export async function googleLoginConfig() {
  await loadSettings();
  const clientId = env("GOOGLE_CLIENT_ID");
  const clientSecret = env("GOOGLE_CLIENT_SECRET");
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret, redirectUri: googleRedirectUri(appUrl()) };
}

export async function googleLoginEnabled() {
  return (await googleLoginConfig()) !== null;
}

export function googleStateCookieOptions(maxAge: number) {
  // SameSite=Lax so the cookie comes back on Google's top-level redirect to the callback.
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  };
}
