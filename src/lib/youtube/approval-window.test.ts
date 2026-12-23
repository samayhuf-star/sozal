import assert from "node:assert/strict";
import test from "node:test";

import { groupByDay, isInWindow, isReminderHour, lastWarningItems, localHour, pendingInWindow, type WindowItem } from "@/lib/youtube/approval-window";

const now = new Date("2026-12-24T00:00:00Z");
const at = (days: number) => new Date(now.getTime() + days * 86_400_000).toISOString();
const item = (key: string, days: number, decision: WindowItem["decision"] = "PENDING"): WindowItem => ({ key, title: key, publishAt: at(days), decision });

test("10-day window includes up to exactly 10 days and excludes past and later slots", () => {
  assert.equal(isInWindow(at(10), now), true);
  assert.equal(isInWindow(at(10.01), now), false);
  assert.equal(isInWindow(at(-0.01), now), false);
  assert.equal(isInWindow(now, now), false);
  assert.equal(isInWindow(null, now), false);
  assert.equal(isInWindow("nope", now), false);
});

test("pending list keeps only pending items in the window, sorted by time", () => {
  const list = [item("c", 5), item("a", 1), item("b", 3, "APPROVED"), item("d", 2, "REMOVED"), item("e", 11)];
  assert.deepEqual(pendingInWindow(list, now).map((i) => i.key), ["a", "c"]);
  assert.deepEqual(pendingInWindow([item("a", 1, "APPROVED")], now), []);
});

test("last warning covers pending slots within 2 days only", () => {
  const list = [item("soon", 1.5), item("edge", 2), item("later", 2.1), item("done", 1, "APPROVED"), item("past", -1)];
  assert.deepEqual(lastWarningItems(list, now).map((i) => i.key), ["soon", "edge"]);
});

test("reminder hour follows the workspace timezone", () => {
  const utc0330 = new Date("2026-12-24T03:30:00Z");
  assert.equal(localHour(utc0330, "Asia/Kolkata"), 9);
  assert.equal(isReminderHour(utc0330, "Asia/Kolkata"), true);
  assert.equal(isReminderHour(utc0330, "UTC"), false);
  assert.equal(isReminderHour(new Date("2026-12-24T09:10:00Z"), "UTC"), true);
  assert.equal(localHour(new Date("2026-12-24T00:00:00Z"), "UTC"), 0);
  assert.equal(localHour(new Date("2026-12-24T05:00:00Z"), "Not/AZone"), 5);
});

test("groups by local day", () => {
  const list = [{ publishAt: "2026-12-25T20:00:00Z" }, { publishAt: "2026-12-25T10:00:00Z" }, { publishAt: "2026-12-26T01:00:00Z" }];
  const groups = groupByDay(list, "Asia/Dhaka");
  assert.deepEqual(groups.map((g) => [g.day, g.items.length]), [["2026-12-25", 1], ["2026-12-26", 2]]);
});
