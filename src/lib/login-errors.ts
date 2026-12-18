/** Pure helpers for the login form's error handling. */

export const STALE_APP_MESSAGE = "Sozal was just updated — refreshing the page...";
export const NOT_ADMIN_MESSAGE = "This account does not have admin access.";
export const RESEND_COOLDOWN_SECONDS = 30;

/** Next.js signals redirect() by throwing an error whose digest starts with NEXT_REDIRECT. */
export function isRedirectError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const digest = (error as { digest?: unknown }).digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}

/**
 * True for failures that usually mean the page was loaded before a deploy
 * (stale Server Action id) or the network dropped. Redirects are never errors.
 */
export function isStaleActionError(error: unknown): boolean {
  if (isRedirectError(error)) return false;
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return /failed to find server action|unrecognized action|server action.*not found|failed to fetch|fetch failed|networkerror|load failed|network request failed|unexpected response/i.test(message);
}

/** Seconds left on a resend cooldown, never negative. */
export function cooldownRemaining(lastSentAt: number, now: number, seconds = RESEND_COOLDOWN_SECONDS): number {
  return Math.max(0, Math.ceil((lastSentAt + seconds * 1000 - now) / 1000));
}
