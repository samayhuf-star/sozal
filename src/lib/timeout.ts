/**
 * Time limits for outbound calls and user-facing actions, so one stalled network call
 * can never leave a button or banner spinning forever.
 */

/** Default per-request limit for Post for Me API calls (connect + response body). */
export const POSTFORME_TIMEOUT_MS = 45_000;
/** Per-request limit for public follower lookups (YouTube Data API, Bluesky). */
export const FOLLOWER_LOOKUP_TIMEOUT_MS = 10_000;
/** Hard limit for one brand's manual "Sync now" / "Refresh now" run. */
export const MANUAL_STATS_SYNC_TIMEOUT_MS = 120_000;
/** Hard limit for a whole manual refresh across every brand on the All brands tab. */
export const MANUAL_STATS_REFRESH_TOTAL_TIMEOUT_MS = 240_000;

export class TimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TimeoutError";
  }
}

/**
 * Resolve with `promise`, or reject with a TimeoutError after `ms`.
 * The underlying work is not cancelled (callers pair this with per-request timeouts);
 * a late settlement is ignored so it never surfaces as an unhandled rejection.
 */
export function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(message)), ms);
  });
  promise.catch(() => undefined);
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Milliseconds left until `deadline` (epoch ms), never below `min`. */
export function remainingMs(deadline: number, min = 0) {
  return Math.max(min, deadline - Date.now());
}
