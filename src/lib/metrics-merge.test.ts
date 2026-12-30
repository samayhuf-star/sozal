import assert from "node:assert/strict";
import test from "node:test";
import { knownMetricsUpdate } from "./metrics-merge";

const now = new Date("2026-12-30T10:00:00Z");

test("a missing number is left out so the stored one stays", () => {
  assert.deepEqual(knownMetricsUpdate({ views: 120, likes: null, comments: undefined }, now), { views: 120, metricsSyncedAt: now });
});

test("a reported zero is a real number and is kept", () => {
  assert.deepEqual(knownMetricsUpdate({ views: 0, likes: 0 }, now), { views: 0, likes: 0, metricsSyncedAt: now });
});

test("nothing reported writes nothing, not even the sync time", () => {
  assert.deepEqual(knownMetricsUpdate({ views: null, likes: null }, now), {});
  assert.deepEqual(knownMetricsUpdate(null, now), {});
});
