import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const workflow = readFileSync(".github/workflows/ci.yml", "utf8");

test("every pull request runs tests, types, lint and build", () => {
  assert.match(workflow, /pull_request/);
  for (const step of ["pnpm test", "tsc --noEmit", "pnpm lint", "pnpm build"]) assert.ok(workflow.includes(step), `missing step: ${step}`);
});

test("the workflow holds no real secret", () => {
  assert.doesNotMatch(workflow, /secrets\./);
});
