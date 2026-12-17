import assert from "node:assert/strict";
import { test } from "node:test";

import { failureText } from "./error-text";

test("plain strings pass through", () => {
  assert.equal(failureText("Failed to process video"), "Failed to process video");
  assert.equal(failureText(null, "Twitter 403 duplicate content"), "Twitter 403 duplicate content");
});

test("nested objects yield their message, not JSON", () => {
  assert.equal(failureText({ error: { message: "Please reduce the amount of data" } }), "Please reduce the amount of data");
  assert.equal(failureText({ details: ["a", "b"] }), "a; b");
});

test("secrets are redacted and long text truncated", () => {
  assert.match(failureText("failed: access_token=abc123 bad") ?? "", /\[redacted\]/);
  assert.equal((failureText("x".repeat(900)) ?? "").length, 400);
});

test("empty input returns null", () => {
  assert.equal(failureText(undefined, "", {}), null);
  assert.equal(failureText(null, undefined), null);
});
