/**
 * Gemini API key pool helpers (pure, unit tested).
 *
 * Sozal reads Gemini keys from GEMINI_API_KEY (kept backwards compatible: it may hold one key
 * or a comma/whitespace separated list) and optionally GEMINI_API_KEYS (comma/whitespace
 * separated extra keys). Admin > Integrations saves override GEMINI_API_KEY in the database,
 * and that saved value wins over the environment, so the pool is stored in GEMINI_API_KEY.
 */

/** Split one or more raw setting values into a de-duplicated, ordered list of keys. */
export function parseGeminiKeys(...raw: (string | undefined | null)[]): string[] {
  const out: string[] = [];
  for (const value of raw) {
    if (!value) continue;
    for (const part of value.split(/[\s,;]+/)) {
      const key = part.trim();
      if (key && !out.includes(key)) out.push(key);
    }
  }
  return out;
}

/**
 * True when the failure is specific to this key (quota/rate limit, rejected or invalid key),
 * so the next key in the pool is worth trying. Other errors (bad request, server errors) are not retried.
 */
export function shouldTryNextGeminiKey(status: number, body: string): boolean {
  if (status === 429 || status === 401 || status === 403) return true;
  if (/RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(body) && status !== 200) return true;
  if ((status === 400 || status === 401) && /API_KEY_INVALID|API key not valid|API key expired/i.test(body)) return true;
  return false;
}
