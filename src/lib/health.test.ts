import assert from "node:assert/strict";
import test from "node:test";
import { evaluateHealth } from "./health";

test("healthy when the database answers and nothing is late", () => {
  assert.equal(evaluateHealth({ databaseOk: true, overduePosts: 0 }).ok, true);
});

test("late posts make it unhealthy, which is how a stopped worker shows", () => {
  const report = evaluateHealth({ databaseOk: true, overduePosts: 3 });
  assert.equal(report.ok, false);
  assert.deepEqual(report.checks.overduePosts, { status: "late", count: 3 });
});

test("a database that is down is unhealthy and the late count is unknown", () => {
  const report = evaluateHealth({ databaseOk: false, overduePosts: null });
  assert.equal(report.ok, false);
  assert.equal(report.checks.database, "down");
  assert.equal(report.checks.overduePosts.status, "unknown");
});
