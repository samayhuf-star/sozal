/**
 * Hard sign-in allowlist. Only these emails may request or verify an OTP, hold a
 * session, use API keys they created, accept invites, or be created by admin tools.
 *
 * SOZAL_ALLOWED_EMAILS (comma separated) replaces the built-in list when set.
 * This reads process.env only, never the AppSetting table, so it cannot be widened
 * from the admin UI or by a missing database row.
 *
 * No "server-only" import here so the module can be unit tested.
 */
export const DEFAULT_ALLOWED_EMAILS = [
  "samayhuf@gmail.com",
  "samayhuf+sozalbrand@gmail.com",
  "samay@krosz.com",
  "internal-owner-1@sozal.pro",
  "internal-owner-2@sozal.pro",
  "internal-owner-3@sozal.pro",
] as const;

function normalise(value: string) {
  return value.trim().toLowerCase();
}

export function allowedEmails(raw: string | undefined = process.env.SOZAL_ALLOWED_EMAILS): string[] {
  const configured = (raw ?? "").split(",").map(normalise).filter(Boolean);
  return configured.length ? configured : [...DEFAULT_ALLOWED_EMAILS];
}

export function isEmailAllowed(email: string | null | undefined, raw?: string): boolean {
  if (!email) return false;
  return allowedEmails(raw).includes(normalise(email));
}

/** Closed by default: a missing AppSetting row means signups are OFF. */
export function signupsFlag(raw: string | null | undefined): boolean {
  if (raw == null) return false;
  return raw === "true" || raw === "1";
}

export const NOT_ALLOWED_MESSAGE = "Sign-in is limited to authorized accounts.";
