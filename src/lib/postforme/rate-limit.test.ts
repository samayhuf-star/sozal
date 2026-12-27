import assert from "node:assert/strict";
import { test } from "node:test";

import { RATE_LIMIT_WAITS_MS, retryRateLimited } from "./rate-limit";

const refused = (status: number) => Object.assign(new Error(`status ${status}`), { status });
const noWait = async () => {};

test("a rate-limited call is sent again until it goes through", async () => {
  let calls = 0;
  assert.equal(await retryRateLimited(async () => { if (++calls < 3) throw refused(429); return "sent"; }, noWait), "sent");
  assert.equal(calls, 3);
});

test("it gives up after the last wait", async () => {
  let calls = 0;
  await assert.rejects(retryRateLimited(async () => { calls++; throw refused(429); }, noWait), /429/);
  assert.equal(calls, RATE_LIMIT_WAITS_MS.length + 1);
});

test("other errors are never sent again, so nothing is posted twice", async () => {
  for (const error of [refused(500), new Error("timed out")]) {
    let calls = 0;
    await assert.rejects(retryRateLimited(async () => { calls++; throw error; }, noWait));
    assert.equal(calls, 1);
  }
});
