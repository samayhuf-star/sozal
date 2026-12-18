/** Pure hashtag helpers shared by bulk edit, the generator and the quality gate (unit tested). */

/**
 * Most hashtags a caption should carry on each network (house limits, not network rules).
 * Every network except the short ones (X, Bluesky) and Quora takes the full 7-8 auto tags.
 * Instagram keeps room for 15 so hand-written tags are not cut.
 */
export const HASHTAG_LIMITS: Record<string, number> = {
  X: 2,
  LINKEDIN: 8,
  INSTAGRAM: 15,
  FACEBOOK: 8,
  YOUTUBE: 8,
  TIKTOK: 8,
  TIKTOK_BUSINESS: 8,
  THREADS: 8,
  PINTEREST: 8,
  BLUESKY: 2,
  QUORA: 0,
};

export function hashtagLimit(platform: string) {
  return HASHTAG_LIMITS[platform] ?? 3;
}

const TAG = /(^|[^\p{L}\p{N}_&])#([\p{L}\p{N}_]+)/gu;

export function normalizeTag(tag: string) {
  return tag.replace(/^#+/, "").replace(/[^\p{L}\p{N}_]/gu, "");
}

/** Hashtags in a text, without the # and in order of appearance (duplicates removed, case-insensitive). */
export function extractHashtags(text: string) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const match of text.matchAll(TAG)) {
    const key = match[2].toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(match[2]);
  }
  return out;
}

export function countHashtags(text: string) {
  return extractHashtags(text).length;
}

/** Clean a list of tags: strip #, drop punctuation and empties, dedupe case-insensitively. */
export function cleanTags(tags: string[]) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const tag = normalizeTag(raw);
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    out.push(tag);
  }
  return out;
}

/** Cap a tag list at the network's limit, keeping the first (most relevant) ones. */
export function limitTags(platform: string, tags: string[]) {
  return cleanTags(tags).slice(0, hashtagLimit(platform));
}

function isTagLine(line: string) {
  const trimmed = line.trim();
  return trimmed.length > 0 && trimmed.split(/\s+/).every((word) => /^#[\p{L}\p{N}_]+$/u.test(word));
}

/**
 * Add hashtags, skipping ones already there and stopping at `max` hashtags in total.
 * New tags join a trailing tag line, or start a new one after a blank line.
 */
export function addHashtags(text: string, tags: string[], max = Number.POSITIVE_INFINITY) {
  const have = new Set(extractHashtags(text).map((tag) => tag.toLowerCase()));
  const room = Math.max(0, max - have.size);
  const fresh = cleanTags(tags).filter((tag) => !have.has(tag.toLowerCase())).slice(0, room);
  if (fresh.length === 0) return { text, added: [] as string[] };
  const addition = fresh.map((tag) => `#${tag}`).join(" ");
  const trimmed = text.replace(/\s+$/, "");
  if (!trimmed) return { text: addition, added: fresh };
  const lines = trimmed.split("\n");
  if (isTagLine(lines[lines.length - 1])) {
    lines[lines.length - 1] = `${lines[lines.length - 1].trimEnd()} ${addition}`;
    return { text: lines.join("\n"), added: fresh };
  }
  return { text: `${trimmed}\n\n${addition}`, added: fresh };
}

/** Remove hashtags (case-insensitive), tidying the spaces and blank lines they leave behind. */
export function removeHashtags(text: string, tags: string[]) {
  const drop = new Set(cleanTags(tags).map((tag) => tag.toLowerCase()));
  if (drop.size === 0) return { text, removed: [] as string[] };
  const removed: string[] = [];
  const stripped = text.replace(TAG, (whole, lead: string, tag: string) => {
    if (!drop.has(tag.toLowerCase())) return whole;
    removed.push(tag);
    return lead;
  });
  if (removed.length === 0) return { text, removed };
  const cleaned = stripped
    .split("\n")
    .map((line) => line.replace(/[ \t]{2,}/g, " ").replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { text: cleaned, removed };
}
