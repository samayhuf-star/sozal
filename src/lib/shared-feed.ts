/**
 * Read-only, cached (5 min) fetch of the shared schedule feeds published on home.esamay.live. Sozal never writes there.
 * refresh bypasses the cache; if the source fails the last good copy is served and marked stale.
 */
const CACHE_MS = 5 * 60 * 1000;
const cache = new Map<string, { at: number; json: unknown }>();

export type FeedFetch =
  | { ok: true; json: unknown; fetchedAt: string; stale: boolean; warning: string | null }
  | { ok: false; error: string; fetchedAt: string };

export async function fetchSharedFeed(url: string, options: { refresh?: boolean; now?: Date } = {}): Promise<FeedFetch> {
  const now = options.now ?? new Date();
  const hit = cache.get(url);
  let stale = false;
  let warning: string | null = null;
  if (!hit || options.refresh || now.getTime() - hit.at > CACHE_MS) {
    try {
      const response = await fetch(url + "?t=" + now.getTime(), { method: "GET", cache: "no-store", signal: AbortSignal.timeout(10_000), headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("The feed answered HTTP " + response.status + ".");
      const json: unknown = await response.json();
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
