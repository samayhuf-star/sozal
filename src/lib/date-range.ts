import { dayKey, shiftDayKey, zonedInputToUtc } from "@/lib/time";

/** Shared date-range model for Stats and Analytics (URL: ?range=...&from=YYYY-MM-DD&to=YYYY-MM-DD). */
export const RANGE_KEYS = ["today", "yesterday", "7d", "14d", "30d", "90d", "this-month", "last-month", "this-year", "custom"] as const;
export type RangeKey = (typeof RANGE_KEYS)[number];

export const RANGE_LABELS: Record<RangeKey, string> = {
  today: "Today",
  yesterday: "Yesterday",
  "7d": "7d",
  "14d": "14d",
  "30d": "30d",
  "90d": "90d",
  "this-month": "This month",
  "last-month": "Last month",
  "this-year": "This year",
  custom: "Custom",
};

export interface DateRange {
  key: RangeKey;
  /** Human label, e.g. "Last 7 days" or "Mar 1 – Mar 14". */
  label: string;
  /** First day (inclusive) and last day (inclusive) in the brand's timezone, YYYY-MM-DD. */
  from: string;
  to: string;
  /** UTC instants: start inclusive, end exclusive. */
  start: Date;
  end: Date;
  /** Whole days covered. */
  days: number;
  timeZone: string;
  /** Set when custom input was invalid and a default was used instead. */
  error: string | null;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_CUSTOM_DAYS = 3 * 366;

function validDay(value: string | undefined | null): value is string {
  if (!value || !DAY_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function utcDay(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function daysBetween(from: string, to: string) {
  return Math.round((utcDay(to) - utcDay(from)) / 86_400_000) + 1;
}

function fmtDay(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC", ...(y !== new Date().getUTCFullYear() ? { year: "numeric" } : {}) }).format(new Date(Date.UTC(y, m - 1, d)));
}

function build(key: RangeKey, from: string, to: string, timeZone: string, label: string, error: string | null = null): DateRange {
  const start = zonedInputToUtc(`${from}T00:00`, timeZone);
  const end = zonedInputToUtc(`${shiftDayKey(to, 1, timeZone)}T00:00`, timeZone);
  return { key, label, from, to, start, end, days: daysBetween(from, to), timeZone, error };
}

/** Resolve URL params into a concrete range in the brand's timezone. Invalid custom input falls back to 7d with an error message. */
export function resolveDateRange(params: { range?: string | null; from?: string | null; to?: string | null }, timeZone: string, now = new Date()): DateRange {
  const today = dayKey(now, timeZone);
  const key = (RANGE_KEYS as readonly string[]).includes(params.range ?? "") ? (params.range as RangeKey) : params.from || params.to ? "custom" : "7d";
  const last = (n: number) => build(key, shiftDayKey(today, -(n - 1), timeZone), today, timeZone, `Last ${n} days`);
  switch (key) {
    case "today":
      return build(key, today, today, timeZone, "Today");
    case "yesterday": {
      const y = shiftDayKey(today, -1, timeZone);
      return build(key, y, y, timeZone, "Yesterday");
    }
    case "7d":
      return last(7);
    case "14d":
      return last(14);
    case "30d":
      return last(30);
    case "90d":
      return last(90);
    case "this-month":
      return build(key, `${today.slice(0, 8)}01`, today, timeZone, "This month");
    case "last-month": {
      const lastOfPrev = shiftDayKey(`${today.slice(0, 8)}01`, -1, timeZone);
      return build(key, `${lastOfPrev.slice(0, 8)}01`, lastOfPrev, timeZone, "Last month");
    }
    case "this-year":
      return build(key, `${today.slice(0, 4)}-01-01`, today, timeZone, "This year");
    case "custom": {
      const from = params.from ?? "";
      const to = params.to ?? from;
      let error: string | null = null;
      if (!validDay(from) || !validDay(to)) error = "Pick a valid start and end date.";
      else if (from > to) error = "The start date is after the end date.";
      else if (daysBetween(from, to) > MAX_CUSTOM_DAYS) error = "Pick a range of 3 years or less.";
      if (error) return { ...last(7), key: "7d", error };
      const capped = to > today ? today : to;
      return build("custom", from, capped < from ? from : capped, timeZone, from === capped ? fmtDay(from) : `${fmtDay(from)} – ${fmtDay(capped)}`);
    }
  }
}

/** Query string for a range (keeps other params via `extra`). */
export function rangeQuery(range: { key: RangeKey; from?: string; to?: string }, extra?: Record<string, string | undefined>) {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(extra ?? {})) if (v) search.set(k, v);
  search.set("range", range.key);
  if (range.key === "custom" && range.from && range.to) {
    search.set("from", range.from);
    search.set("to", range.to);
  }
  return search.toString();
}

export function inRange(value: Date | string | null | undefined, range: Pick<DateRange, "start" | "end">) {
  if (!value) return false;
  const time = typeof value === "string" ? Date.parse(value) : value.getTime();
  return Number.isFinite(time) && time >= range.start.getTime() && time < range.end.getTime();
}
