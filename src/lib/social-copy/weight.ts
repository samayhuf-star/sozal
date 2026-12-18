/**
 * Weighted length for X and Bluesky (pure, unit tested).
 * Every link counts 23, CJK characters and emoji count 2, everything else 1.
 * This is the conservative reading of X's rules; Bluesky counts graphemes, so it never undercounts there.
 */
export const URL_WEIGHT = 23;

const URL_RE = /https?:\/\/[^\s]+/giu;
const WIDE_RE = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]|\p{Extended_Pictographic}/u;

function wideCount(text: string) {
  let n = 0;
  for (const char of text) if (WIDE_RE.test(char)) n += 1;
  return n;
}

function plainWeight(text: string) {
  let n = 0;
  for (const char of text) n += WIDE_RE.test(char) ? 2 : 1;
  return n;
}

export function weightedLength(text: string) {
  let total = 0;
  let last = 0;
  for (const match of text.matchAll(URL_RE)) {
    const start = match.index ?? 0;
    total += plainWeight(text.slice(last, start)) + URL_WEIGHT;
    last = start + match[0].length;
  }
  return total + plainWeight(text.slice(last));
}

/** Exported for tests: how many characters count double. */
export const wideCharacters = wideCount;

/**
 * Cut `text` so its weight is at most `max`. Cuts between words (a link is never cut in half: it is
 * kept whole or dropped) and adds an ellipsis when it cut. Never throws.
 */
export function truncateWeighted(text: string, max: number, weigh: (value: string) => number = weightedLength) {
  const clean = text.trim();
  if (max <= 0) return "";
  if (weigh(clean) <= max) return clean;
  const parts = clean.split(/(\s+)/);
  let out = "";
  for (const part of parts) {
    if (weigh(`${out}${part}…`) > max) break;
    out += part;
  }
  out = out.trimEnd();
  if (!out) {
    // One very long word (or link): fall back to characters.
    for (const char of clean) {
      if (weigh(`${out}${char}…`) > max) break;
      out += char;
    }
  }
  const result = out ? `${out}…` : "";
  return weigh(result) <= max ? result : "";
}
