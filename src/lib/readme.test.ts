import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const readme = readFileSync("README.md", "utf8");

test("the README does not call the shipped API and Autopilot unwired", () => {
  assert.doesNotMatch(readme, /public REST API[^.]*not wired up/i);
  assert.match(readme, /\/api\/v1/);
  assert.match(readme, /Autopilot/);
});

test("the README names the deeper health check", () => {
  assert.match(readme, /\/api\/health\/deep/);
});
