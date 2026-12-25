import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("assistant route always answers with Gemini", () => {
  const route = readFileSync(new URL("../../app/api/assistant/route.ts", import.meta.url), "utf8");
  assert.match(route, /provider: "gemini"/);
  assert.doesNotMatch(route, /provider: input\.provider/);
});

test("assistant Gemini call falls back across Gemini models", () => {
  const providers = readFileSync(new URL("./providers.ts", import.meta.url), "utf8");
  assert.match(providers, /gemini-3\.5-flash-lite/);
  assert.match(providers, /return \["gemini"\]/);
});
