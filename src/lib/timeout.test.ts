import assert from "node:assert/strict";
import { test } from "node:test";

import { remainingMs, TimeoutError, withTimeout } from "./timeout";

test("withTimeout resolves when the work finishes in time", async () => {
  assert.equal(await withTimeout(Promise.resolve(42), 1000, "too slow"), 42);
});

test("withTimeout rejects with TimeoutError when the work never settles", async () => {
  const never = new Promise<never>(() => undefined);
  await assert.rejects(withTimeout(never, 20, "Stats sync timed out"), (error: unknown) => error instanceof TimeoutError && (error as Error).message === "Stats sync timed out");
});

test("withTimeout passes through the original rejection", async () => {
  await assert.rejects(withTimeout(Promise.reject(new Error("upstream")), 1000, "too slow"), /upstream/);
});

test("a late rejection after the timeout is swallowed", async () => {
  let fail: (error: Error) => void = () => undefined;
  const late = new Promise<never>((_, reject) => {
    fail = reject;
  });
  await assert.rejects(withTimeout(late, 10, "too slow"), TimeoutError);
  fail(new Error("late"));
  await new Promise((resolve) => setTimeout(resolve, 20));
});

test("remainingMs never goes below the minimum", () => {
  assert.equal(remainingMs(Date.now() - 5000), 0);
  assert.ok(remainingMs(Date.now() + 5000) > 4000);
});
