import assert from "node:assert/strict";
import { test } from "node:test";

import { DEFAULT_OLLAMA_MODEL, isModelMissing, ollamaModelCandidates, ollamaNumCtx } from "./ollama-config";

test("default model is the one installed on kiro-server", () => {
  assert.equal(DEFAULT_OLLAMA_MODEL, "qwen2.5:3b");
  assert.deepEqual(ollamaModelCandidates(undefined, undefined), ["qwen2.5:3b", "qwen2.5-3b-8k"]);
});

test("model is configurable and de-duplicated", () => {
  assert.deepEqual(ollamaModelCandidates("llama3.2:3b", "qwen2.5:3b, llama3.2:3b"), ["llama3.2:3b", "qwen2.5:3b"]);
  assert.deepEqual(ollamaModelCandidates("  ", ""), ["qwen2.5:3b"]);
});

test("num_ctx falls back on junk", () => {
  assert.equal(ollamaNumCtx(undefined), 8192);
  assert.equal(ollamaNumCtx("abc"), 8192);
  assert.equal(ollamaNumCtx("4096"), 4096);
});

test("missing model detection", () => {
  assert.equal(isModelMissing(404, ""), true);
  assert.equal(isModelMissing(500, 'model "x" not found, try pulling it first'), true);
  assert.equal(isModelMissing(500, "out of memory"), false);
});
