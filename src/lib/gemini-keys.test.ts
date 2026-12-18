import assert from "node:assert/strict";
import { test } from "node:test";

import { parseGeminiKeys, shouldTryNextGeminiKey } from "./gemini-keys";

test("single key stays a single key", () => {
  assert.deepEqual(parseGeminiKeys("abc"), ["abc"]);
  assert.deepEqual(parseGeminiKeys(undefined, null, ""), []);
});

test("comma, semicolon and whitespace separated lists are split, ordered and de-duplicated", () => {
  assert.deepEqual(parseGeminiKeys("a, b,c"), ["a", "b", "c"]);
  assert.deepEqual(parseGeminiKeys("a;b\nc"), ["a", "b", "c"]);
  assert.deepEqual(parseGeminiKeys("a,b", "b,c"), ["a", "b", "c"]);
});

test("falls back to the next key only on key-specific failures", () => {
  assert.equal(shouldTryNextGeminiKey(429, ""), true);
  assert.equal(shouldTryNextGeminiKey(403, "PERMISSION_DENIED"), true);
  assert.equal(shouldTryNextGeminiKey(400, "API_KEY_INVALID"), true);
  assert.equal(shouldTryNextGeminiKey(400, "invalid generationConfig"), false);
  assert.equal(shouldTryNextGeminiKey(500, "internal"), false);
});
