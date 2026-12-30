/** Lower case, no links, no punctuation, single spaces: two captions that read the same compare equal. */
export function normalizeCaption(text: string) {
  return text
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function words(text: string) {
  return new Set(normalizeCaption(text).split(" ").filter(Boolean));
}

/** Share of words two captions have in common, 0 to 1. */
export function captionSimilarity(a: string, b: string) {
  const left = words(a);
  const right = words(b);
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return shared / new Set([...left, ...right]).size;
}

export const REPEAT_DAYS = 14;
export const REPEAT_THRESHOLD = 0.9;

export type EarlierPost = { id: string; caption: string; accountIds: string[] };

/** Earlier posts on one of the same accounts whose text is near-identical. Short captions need an exact match. */
export function findRepeats(caption: string, accountIds: string[], earlier: EarlierPost[]) {
  const mine = new Set(accountIds);
  const text = normalizeCaption(caption);
  if (text.length === 0) return [];
  return earlier.filter((post) => {
    if (!post.accountIds.some((id) => mine.has(id))) return false;
    return normalizeCaption(post.caption) === text || captionSimilarity(caption, post.caption) >= REPEAT_THRESHOLD;
  });
}
