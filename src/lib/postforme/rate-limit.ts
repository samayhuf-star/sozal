/** Waits between tries when Post for Me answers 429 (its limit is per second, so a short wait is enough). */
export const RATE_LIMIT_WAITS_MS = [2_000, 5_000, 10_000];
const MAX_WAIT_MS = 15_000;

/**
 * Run a call again when it was refused with a 429. Several posts due at the same minute used to hit the limit and be
 * marked failed at once. Any other error, a timeout included, is thrown straight away: the call may have gone through.
 */
export async function retryRateLimited<T>(call: () => Promise<T>, sleep: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms))): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await call();
    } catch (error) {
      const failure = error as { status?: number; retryAfter?: number | null } | null;
      if (failure?.status !== 429 || attempt >= RATE_LIMIT_WAITS_MS.length) throw error;
      const asked = (failure.retryAfter ?? 0) * 1000;
      // The random part keeps posts that were refused together from all coming back together.
      await sleep(Math.min(Math.max(asked, RATE_LIMIT_WAITS_MS[attempt]), MAX_WAIT_MS) + Math.random() * 1_000);
    }
  }
}
