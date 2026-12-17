/** Strict GIF / Reel alternation for the high-value 30-day generator (pure, unit tested). */
import { dayKey, shiftDayKey } from "@/lib/time";

export type AlternatingKind = "GIF" | "VIDEO";

/** Day 1 (index 0) is a GIF, day 2 a Reel/Short, day 3 a GIF, and so on. */
export function alternatingKind(dayIndex: number): AlternatingKind {
  if (!Number.isInteger(dayIndex) || dayIndex < 0) throw new RangeError("dayIndex must be a whole number, 0 or more.");
  return dayIndex % 2 === 0 ? "GIF" : "VIDEO";
}

/** Whole calendar days from `startKey` to `dateKey` (both YYYY-MM-DD, same timezone). */
export function dayIndexBetween(startKey: string, dateKey: string) {
  const a = Date.UTC(Number(startKey.slice(0, 4)), Number(startKey.slice(5, 7)) - 1, Number(startKey.slice(8, 10)));
  const b = Date.UTC(Number(dateKey.slice(0, 4)), Number(dateKey.slice(5, 7)) - 1, Number(dateKey.slice(8, 10)));
  return Math.round((b - a) / 86_400_000);
}

/** The kind for a calendar day, derived from the start date alone (so re-planning never shifts it). */
export function kindForDate(startDate: string, dateKey: string): AlternatingKind {
  return alternatingKind(dayIndexBetween(startDate, dateKey));
}

/** One entry per day: date, day index and kind. Deterministic from the start date. */
export function thirtyDayPlan(startDate: string, timeZone: string, days = 30) {
  return Array.from({ length: days }, (_, dayIndex) => ({
    dayIndex,
    date: shiftDayKey(startDate, dayIndex, timeZone),
    kind: alternatingKind(dayIndex),
  }));
}

export { dayKey };
