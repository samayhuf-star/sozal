/** Pure Ollama settings helpers (no server-only import, unit tested). */

/** Exists on the Sozal Ollama host (kiro-server); stock tag so it can be pulled anywhere. */
export const DEFAULT_OLLAMA_MODEL = "qwen2.5:3b";
/** Same weights with num_ctx 8192 baked in; tried when the primary model is missing. */
export const DEFAULT_OLLAMA_FALLBACK_MODELS = "qwen2.5-3b-8k";
export const DEFAULT_OLLAMA_NUM_CTX = 8192;

export function ollamaModelCandidates(primary: string | undefined, fallbacksCsv: string | undefined): string[] {
  const list = [primary?.trim() || DEFAULT_OLLAMA_MODEL, ...(fallbacksCsv ?? DEFAULT_OLLAMA_FALLBACK_MODELS).split(",")]
    .map((name) => name.trim())
    .filter(Boolean);
  return [...new Set(list)];
}

export function ollamaNumCtx(raw: string | undefined): number {
  const n = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(n) && n >= 1024 && n <= 131072 ? n : DEFAULT_OLLAMA_NUM_CTX;
}

/** Ollama answers 404 / "model ... not found" when the tag is not pulled. */
export function isModelMissing(status: number, body: string) {
  return status === 404 || /model\s+['"]?[^'"\s]+['"]?\s+not found|try pulling it first/i.test(body);
}
