/**
 * Pure helpers for the Gemini key pool (usage %, quota day, failover decisions). Unit tested.
 *
 * Gemini free-tier daily quotas reset at midnight Pacific time, so the quota day is the
 * calendar date in America/Los_Angeles.
 */

export const DEFAULT_DAILY_LIMIT = 1500;
export const RPM_COOLDOWN_MS = 60_000;
export const REJECTED_KEY_COOLDOWN_MS = 6 * 60 * 60_000;
const PT = "America/Los_Angeles";

/** YYYY-MM-DD of the quota day (Pacific time) for the given instant. */
export function quotaDay(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: PT, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

function ptOffsetMs(at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: PT, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? "0");
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** Instant of the next midnight Pacific time after `now` (the free-tier daily reset). */
export function nextQuotaReset(now: Date = new Date()): Date {
  const [y, m, d] = quotaDay(now).split("-").map(Number);
  const nextLocalMidnightAsUtc = Date.UTC(y, m - 1, d + 1, 0, 0, 0);
  // Convert PT wall time to UTC; re-check the offset once in case a DST change sits in between.
  let guess = new Date(nextLocalMidnightAsUtc - ptOffsetMs(new Date(nextLocalMidnightAsUtc)));
  guess = new Date(nextLocalMidnightAsUtc - ptOffsetMs(guess));
  return guess;
}

export function maskGeminiKey(key: string): string {
  const k = key.trim();
  if (k.length <= 10) return "••••";
  return `${k.slice(0, 4)}...${k.slice(-4)}`;
}

export type UsageFields = {
  usageDate: string;
  requestsToday: number;
  tokensToday: number;
  errorsToday: number;
  dailyLimit: number;
  exhaustedUntil: Date | null;
};

/** Counters as they are for the current quota day (zeroed when the stored day is older). */
export function rolledUsage(row: UsageFields, now: Date = new Date()) {
  const today = quotaDay(now);
  if (row.usageDate === today) return { requestsToday: row.requestsToday, tokensToday: row.tokensToday, errorsToday: row.errorsToday, rolled: false };
  return { requestsToday: 0, tokensToday: 0, errorsToday: 0, rolled: true };
}

export function isExhausted(row: Pick<UsageFields, "exhaustedUntil">, now: Date = new Date()): boolean {
  return Boolean(row.exhaustedUntil && row.exhaustedUntil.getTime() > now.getTime());
}

/** Usage percent: 100 while quota-exhausted / cooling down, else requests today / daily limit. */
export function usagePercent(row: UsageFields, now: Date = new Date()): number {
  if (isExhausted(row, now)) return 100;
  const { requestsToday } = rolledUsage(row, now);
  const limit = row.dailyLimit > 0 ? row.dailyLimit : DEFAULT_DAILY_LIMIT;
  if (requestsToday >= limit) return 100;
  return Math.min(100, Math.round((requestsToday / limit) * 100));
}

export type KeyStatus = "active" | "standby" | "exhausted" | "disabled";

export const STATUS_LABELS: Record<KeyStatus, string> = {
  active: "Active (In Use)",
  standby: "Standby",
  exhausted: "Exhausted — Auto-failed over",
  disabled: "Disabled",
};

export type PoolRow = UsageFields & { id: string; position: number; enabled: boolean };

/** True when the key may take the next request. */
export function isUsable(row: PoolRow, now: Date = new Date()): boolean {
  if (!row.enabled) return false;
  if (isExhausted(row, now)) return false;
  const { requestsToday } = rolledUsage(row, now);
  return requestsToday < (row.dailyLimit > 0 ? row.dailyLimit : DEFAULT_DAILY_LIMIT);
}

/** Usable keys in failover order (position ascending). */
export function orderedUsable<T extends PoolRow>(rows: T[], now: Date = new Date()): T[] {
  return rows.filter((r) => isUsable(r, now)).sort((a, b) => a.position - b.position);
}

export function keyStatus(row: PoolRow, activeId: string | null, now: Date = new Date()): KeyStatus {
  if (!row.enabled) return "disabled";
  if (!isUsable(row, now)) return "exhausted";
  return row.id === activeId ? "active" : "standby";
}

export type FailureKind = "daily" | "rate" | "rejected" | "other";

/** Classify a failed Gemini response: daily quota, per-minute rate limit, rejected/invalid key, or other. */
export function classifyGeminiFailure(status: number, body: string): FailureKind {
  if (status === 429 || /RESOURCE_EXHAUSTED/i.test(body)) {
    if (/PerDay|per day|daily/i.test(body)) return "daily";
    return "rate";
  }
  if (status === 401 || status === 403) return "rejected";
  if ((status === 400) && /API_KEY_INVALID|API key not valid|API key expired/i.test(body)) return "rejected";
  return "other";
}

/** When a failed key becomes usable again. */
export function exhaustedUntilFor(kind: FailureKind, now: Date = new Date()): Date | null {
  if (kind === "daily") return nextQuotaReset(now);
  if (kind === "rate") return new Date(now.getTime() + RPM_COOLDOWN_MS);
  if (kind === "rejected") return new Date(now.getTime() + REJECTED_KEY_COOLDOWN_MS);
  return null;
}

/**
 * Free-tier 429 quotas are per project AND per model (quotaId like
 * GenerateRequestsPerDayPerProjectPerModel-FreeTier). A daily limit hit on the
 * image model must not stop the same key from answering text/chat requests.
 */
export function isModelScopedQuota(status: number, body: string): boolean {
  if (!(status === 429 || /RESOURCE_EXHAUSTED/i.test(body))) return false;
  return /PerModel|per model/i.test(body) || /"model"\s*:/i.test(body);
}

/** A stored key-level pause that came from a quota 429, not from a rejected key. */
export function isQuotaPause(lastError: string | null | undefined): boolean {
  return /^HTTP 429 (daily|rate)\b/.test(lastError ?? "");
}
