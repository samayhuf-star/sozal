import assert from "node:assert/strict";
import test from "node:test";

import { alternatingKind, dayIndexBetween, kindForDate, thirtyDayPlan } from "./alternation";

test("day 1 is a GIF, day 2 a Reel, day 3 a GIF", () => {
  assert.deepEqual([0, 1, 2, 3].map(alternatingKind), ["GIF", "VIDEO", "GIF", "VIDEO"]);
});

test("30 days strictly alternate with no repeats back to back", () => {
  const plan = thirtyDayPlan("2026-12-18", "Asia/Kolkata");
  assert.equal(plan.length, 30);
  assert.equal(plan[0].kind, "GIF");
  assert.equal(plan[29].kind, "VIDEO");
  for (let i = 1; i < plan.length; i += 1) assert.notEqual(plan[i].kind, plan[i - 1].kind);
  assert.equal(plan.filter((day) => day.kind === "GIF").length, 15);
  assert.equal(plan[29].date, "2027-01-16");
});

test("the kind depends only on the start date, not on how many posts a day", () => {
  assert.equal(kindForDate("2026-12-18", "2026-12-18"), "GIF");
  assert.equal(kindForDate("2026-12-18", "2026-12-19"), "VIDEO");
  assert.equal(kindForDate("2026-12-18", "2027-01-02"), "VIDEO");
  assert.equal(dayIndexBetween("2026-12-31", "2027-01-02"), 2);
});

test("same input, same plan (deterministic)", () => {
  assert.deepEqual(thirtyDayPlan("2026-03-01", "America/New_York"), thirtyDayPlan("2026-03-01", "America/New_York"));
});

test("rejects bad day indexes", () => {
  assert.throws(() => alternatingKind(-1));
  assert.throws(() => alternatingKind(1.5));
});
