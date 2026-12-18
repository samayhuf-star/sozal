/** Pure aggregation helpers for the Post for Me usage panel (no server-only import, unit tested). */

const BDT_OFFSET_MS = 6 * 60 * 60 * 1000; // Asia/Dhaka is UTC+6 with no DST.
const DAY_MS = 24 * 60 * 60 * 1000;

export type BdtBoundaries = { todayStart: Date; last7dStart: Date; monthStart: Date };

/** Start of today and of the current calendar month in Asia/Dhaka, as UTC instants. */
export function bdtBoundaries(now: Date): BdtBoundaries {
  const shifted = new Date(now.getTime() + BDT_OFFSET_MS);
  const dayStartShifted = Math.floor(shifted.getTime() / DAY_MS) * DAY_MS;
  const monthStartShifted = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), 1);
  return {
    todayStart: new Date(dayStartShifted - BDT_OFFSET_MS),
    last7dStart: new Date(now.getTime() - 7 * DAY_MS),
    monthStart: new Date(monthStartShifted - BDT_OFFSET_MS),
  };
}

export function formatBdt(date: Date) {
  return `${new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date)} BDT`;
}

export type AccountSummary = {
  total: number;
  connected: number;
  disconnected: number;
  byPlatform: Record<string, number>;
};

/** Reads only platform + status from each account. Tokens and every other field are dropped. */
export function summarizeAccounts(rows: unknown[], metaTotal?: number | null): AccountSummary {
  const byPlatform: Record<string, number> = {};
  let connected = 0;
  let disconnected = 0;
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    const platform = typeof record.platform === "string" && record.platform ? record.platform : "unknown";
    byPlatform[platform] = (byPlatform[platform] ?? 0) + 1;
    const status = typeof record.status === "string" ? record.status.toLowerCase() : "";
    if (status === "disconnected") disconnected += 1;
    else connected += 1;
  }
  const counted = connected + disconnected;
  return {
    total: typeof metaTotal === "number" && metaTotal >= counted ? metaTotal : counted,
    connected,
    disconnected,
    byPlatform,
  };
}

export type PostCounts = { today: number; last7d: number; month: number };

/** Counts posts by created_at. Rows without a parseable date only count toward the all-time total. */
export function countPostsByWindow(rows: unknown[], bounds: BdtBoundaries, now: Date): PostCounts {
  const counts: PostCounts = { today: 0, last7d: 0, month: 0 };
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const raw = (row as Record<string, unknown>).created_at;
    const time = typeof raw === "string" || typeof raw === "number" ? new Date(raw).getTime() : NaN;
    if (!Number.isFinite(time) || time > now.getTime()) continue;
    if (time >= bounds.todayStart.getTime()) counts.today += 1;
    if (time >= bounds.last7dStart.getTime()) counts.last7d += 1;
    if (time >= bounds.monthStart.getTime()) counts.month += 1;
  }
  return counts;
}

export type RateLimit = { limit: number | null; remaining: number | null; reset: string | null };

export function readRateLimit(headers: { get(name: string): string | null }): RateLimit | null {
  const num = (name: string) => {
    const value = headers.get(name);
    if (value === null || value.trim() === "") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  };
  const limit = num("x-ratelimit-limit");
  const remaining = num("x-ratelimit-remaining");
  const resetRaw = headers.get("x-ratelimit-reset");
  const reset = resetRaw ? resetRaw.slice(0, 40) : null;
  if (limit === null && remaining === null && !reset) return null;
  return { limit, remaining, reset };
}

export function metaTotal(body: unknown): number | null {
  if (!body || typeof body !== "object") return null;
  const meta = (body as Record<string, unknown>).meta;
  if (!meta || typeof meta !== "object") return null;
  const total = (meta as Record<string, unknown>).total;
  return typeof total === "number" && Number.isFinite(total) ? total : null;
}

export function dataRows(body: unknown): unknown[] {
  if (Array.isArray(body)) return body;
  if (body && typeof body === "object") {
    const data = (body as Record<string, unknown>).data;
    if (Array.isArray(data)) return data;
  }
  return [];
}

