/**
 * Read-only, cached (5 min) fetch of the private schedule feeds on esamay.live. Sozal never writes there.
 * The key comes from SCHEDULE_FEED_KEY (server only). It is sent to FEED_ORIGIN and nowhere else, and never put in an error.
 * refresh bypasses the cache; if the source fails the last good copy is served and marked stale.
 */
const CACHE_MS = 5 * 60 * 1000;
const FEED_ORIGIN = "https://esamay.live";
export const FEED_NOT_CONNECTED = "Feed not connected. The feed key is not set on the Sozal server.";
const cache = new Map<string, { at: number; json: unknown }>();

export type FeedFetch =
  | { ok: true; json: unknown; fetchedAt: string; stale: boolean; warning: string | null }
  | { ok: false; error: string; fetchedAt: string };

export async function fetchSharedFeed(url: string, options: { refresh?: boolean; now?: Date } = {}): Promise<FeedFetch> {
  const now = options.now ?? new Date();
  const key = process.env.SCHEDULE_FEED_KEY?.trim();
  if (!key) return { ok: false, error: FEED_NOT_CONNECTED, fetchedAt: now.toISOString() };
  if (new URL(url).origin !== FEED_ORIGIN) return { ok: false, error: "This feed address is not allowed.", fetchedAt: now.toISOString() };
  const hit = cache.get(url);
  let stale = false;
  let warning: string | null = null;
  if (!hit || options.refresh || now.getTime() - hit.at > CACHE_MS) {
    try {
      // redirect "manual": fetch would forward X-Feed-Key to wherever a redirect points. A 3xx fails the ok check below.
      // Raw fetch errors are replaced because Node quotes an invalid header value (the key) in its message.
      const response = await fetch(url, { method: "GET", cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(10_000), headers: { Accept: "application/json", "X-Feed-Key": key } }).catch(() => {
        throw new Error("Could not reach the feed.");
      });
      if (!response.ok) throw new Error("The feed answered HTTP " + response.status + ".");
      const json: unknown = await response.json().catch(() => {
        throw new Error("The feed did not answer with JSON.");
      });
      const version = json && typeof json === "object" ? (json as Record<string, unknown>).schema_version : null;
      if (typeof version !== "string" || !version.startsWith("1.")) throw new Error("Unsupported feed schema_version " + String(version) + " (expected 1.x).");
      cache.set(url, { at: now.getTime(), json });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not reach the feed.";
      if (!hit) return { ok: false, error: message, fetchedAt: now.toISOString() };
      stale = true;
      warning = message + " Showing the last copy from " + new Date(hit.at).toISOString() + ".";
    }
  }
  const entry = cache.get(url);
  if (!entry) return { ok: false, error: "No data.", fetchedAt: now.toISOString() };
  return { ok: true, json: entry.json, fetchedAt: new Date(entry.at).toISOString(), stale, warning };
}

export type Json = Record<string, unknown>;
export const str = (value: unknown, fallback = "") => (typeof value === "string" ? value : fallback);
export const rec = (value: unknown): Json => (value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {});
export const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
export const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
