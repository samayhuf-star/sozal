import assert from "node:assert/strict";
import { test } from "node:test";

import { postsInWindow, recapOutcome, recapWindows } from "./day-recap";

const d = (value: string) => new Date(value);
const now = d("2026-12-28T07:26:00Z"); // 12:56 PM in India

test("days follow the brand's clock, not UTC", () => {
  const { today, yesterday } = recapWindows(now, "Asia/Kolkata");
  assert.equal(today.key, "2026-12-28");
  assert.deepEqual(today.start, d("2026-12-27T18:30:00Z"));
  assert.deepEqual(today.end, d("2026-12-28T18:30:00Z"));
  assert.equal(yesterday.key, "2026-12-27");
  assert.deepEqual(yesterday.end, today.start);
});

test("midnight belongs to the new day and publishedAt wins over scheduledAt", () => {
  const { today, yesterday } = recapWindows(now, "Asia/Kolkata");
  const midnight = { id: "a", publishedAt: d("2026-12-27T18:30:00Z"), scheduledAt: d("2026-12-27T18:00:00Z") };
  const late = { id: "b", publishedAt: null, scheduledAt: d("2026-12-27T18:29:59Z") };
  assert.deepEqual(postsInWindow([late, midnight], today).map((p) => p.id), ["a"]);
  assert.deepEqual(postsInWindow([late, midnight], yesterday).map((p) => p.id), ["b"]);
});

test("a post counts as sent once one network took it", () => {
  const base = { publishedAt: null, scheduledAt: d("2026-12-28T05:00:00Z") };
  assert.equal(recapOutcome({ ...base, status: "PARTIAL", targets: [{ status: "FAILED" }, { status: "PUBLISHED" }] }, now), "sent");
  assert.equal(recapOutcome({ ...base, status: "FAILED", targets: [{ status: "FAILED" }] }, now), "failed");
  assert.equal(recapOutcome({ ...base, status: "PUBLISHING", targets: [{ status: "PUBLISHING" }] }, now), "sending");
  assert.equal(recapOutcome({ status: "PUBLISHING", publishedAt: null, scheduledAt: d("2026-12-28T13:00:00Z"), targets: [{ status: "PUBLISHING" }] }, now), null);
});
