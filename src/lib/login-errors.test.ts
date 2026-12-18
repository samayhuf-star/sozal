import assert from "node:assert/strict";
import test from "node:test";

import { cooldownRemaining, isRedirectError, isStaleActionError } from "./login-errors";

test("detects NEXT_REDIRECT errors by digest", () => {
  const err = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/admin;307;" });
  assert.equal(isRedirectError(err), true);
  assert.equal(isStaleActionError(err), false);
  assert.equal(isRedirectError(new Error("boom")), false);
  assert.equal(isRedirectError(null), false);
});

test("detects stale server action and network failures", () => {
  assert.equal(isStaleActionError(new Error("Failed to find Server Action \"abc\". This request might be from an older or newer deployment.")), true);
  assert.equal(isStaleActionError(new TypeError("Failed to fetch")), true);
  assert.equal(isStaleActionError(new TypeError("Load failed")), true);
  assert.equal(isStaleActionError(new Error("Something else")), false);
  assert.equal(isStaleActionError(undefined), false);
});

test("cooldownRemaining counts down and floors at zero", () => {
  assert.equal(cooldownRemaining(0, 0), 30);
  assert.equal(cooldownRemaining(0, 10_500), 20);
  assert.equal(cooldownRemaining(0, 30_000), 0);
  assert.equal(cooldownRemaining(0, 99_000), 0);
});
