import assert from "node:assert/strict";
import { test } from "node:test";

import { broaderRangeHint, emptyPeriodLabel, formatWindow, mergeHistory, postHistoryByAccount } from "./period-label";

const Z = "Asia/Dhaka";
const now = new Date("2026-12-18T04:52:00Z");
const win = { from: "2026-12-12", to: "2026-12-18", start: new Date("2026-12-11T18:00:00Z"), timeZone: Z, now };

test("last post before window", () => {
  const label = emptyPeriodLabel({ ...win, history: { lastPostAt: new Date("2026-12-06T09:00:00Z"), hasUndated: false } });
  assert.equal(label, "No posts Dec 12\u201318 \u00b7 last post Dec 6");
});

test("last post date uses the brand zone (late UTC evening is next day in Dhaka)", () => {
  const label = emptyPeriodLabel({ ...win, history: { lastPostAt: new Date("2026-12-05T20:30:00Z"), hasUndated: false } });
  assert.match(label, /last post Dec 6$/);
});

test("different year shows the year", () => {
  const label = emptyPeriodLabel({ ...win, history: { lastPostAt: new Date("2025-11-20T09:00:00Z"), hasUndated: false } });
  assert.match(label, /last post Nov 20, 2025$/);
});

test("never posted", () => {
  assert.equal(emptyPeriodLabel({ ...win, history: { lastPostAt: null, hasUndated: false } }), "No posts yet");
});

test("undated posts and no dated post: never claims 'No posts yet'", () => {
  assert.equal(emptyPeriodLabel({ ...win, history: { lastPostAt: null, hasUndated: true } }), "No posts in this window");
});

test("undated posts plus a dated one say 'last dated post'", () => {
  const label = emptyPeriodLabel({ ...win, history: { lastPostAt: new Date("2026-12-06T09:00:00Z"), hasUndated: true } });
  assert.match(label, /last dated post Dec 6$/);
});

test("past window with later posts omits the last-post part", () => {
  const label = emptyPeriodLabel({ ...win, from: "2026-11-01", to: "2026-11-07", start: new Date("2026-10-31T18:00:00Z"), history: { lastPostAt: new Date("2026-12-06T09:00:00Z"), hasUndated: false } });
  assert.equal(label, "No posts Nov 1\u20137");
});

test("window formatting", () => {
  assert.equal(formatWindow("2026-12-18", "2026-12-18", now, Z), "Dec 18");
  assert.equal(formatWindow("2026-11-28", "2026-12-04", now, Z), "Nov 28\u2013Dec 4");
  assert.equal(formatWindow("2025-12-28", "2026-01-03", now, Z), "Dec 28, 2025\u2013Jan 3, 2026");
});

test("history per account ignores future dates and flags undated", () => {
  const map = postHistoryByAccount(
    [
      { accountId: "a", postedAt: new Date("2026-12-03T00:00:00Z") },
      { accountId: "a", postedAt: new Date("2026-12-06T00:00:00Z") },
      { accountId: "a", postedAt: new Date("2027-01-01T00:00:00Z") },
      { accountId: "b", postedAt: null },
    ],
    now,
  );
  assert.equal(map.get("a")?.lastPostAt?.toISOString(), "2026-12-06T00:00:00.000Z");
  assert.equal(map.get("a")?.hasUndated, false);
  assert.deepEqual(map.get("b"), { lastPostAt: null, hasUndated: true });
  const merged = mergeHistory([...map.values()]);
  assert.equal(merged.hasUndated, true);
  assert.equal(merged.lastPostAt?.toISOString(), "2026-12-06T00:00:00.000Z");
});

test("broader range hint prefers 30d, then 90d, skips non-wider", () => {
  const ranges = [
    { key: "30d" as const, days: 30, start: new Date("2026-11-18T18:00:00Z"), end: new Date("2026-12-18T18:00:00Z") },
    { key: "90d" as const, days: 90, start: new Date("2026-09-19T18:00:00Z"), end: new Date("2026-12-18T18:00:00Z") },
  ];
  const base = { currentKey: "7d", currentDays: 7, ranges };
  assert.equal(broaderRangeHint({ ...base, postDates: [new Date("2026-12-06T00:00:00Z")] }), "30d");
  assert.equal(broaderRangeHint({ ...base, postDates: [new Date("2026-10-06T00:00:00Z")] }), "90d");
  assert.equal(broaderRangeHint({ ...base, postDates: [new Date("2026-01-06T00:00:00Z"), null] }), null);
  assert.equal(broaderRangeHint({ ...base, currentKey: "30d", currentDays: 30, postDates: [new Date("2026-10-06T00:00:00Z")] }), "90d");
  assert.equal(broaderRangeHint({ ...base, currentKey: "90d", currentDays: 90, postDates: [new Date("2026-10-06T00:00:00Z")] }), null);
});
