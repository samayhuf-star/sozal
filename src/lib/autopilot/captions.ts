import type { SocialPlatform } from "@prisma/client";

/**
 * How each network wants a caption: its length limit and how many hashtags read well there.
 * Limits follow src/lib/platforms.ts; hashtag counts are house style, not network rules.
 */
const RULES: Record<SocialPlatform, { limit: number; tags: number; hashtagsInline: boolean }> = {
  INSTAGRAM: { limit: 2200, tags: 12, hashtagsInline: false },
  FACEBOOK: { limit: 5000, tags: 3, hashtagsInline: false },
  X: { limit: 280, tags: 2, hashtagsInline: true },
  LINKEDIN: { limit: 3000, tags: 4, hashtagsInline: false },
  TIKTOK: { limit: 2200, tags: 5, hashtagsInline: false },
  TIKTOK_BUSINESS: { limit: 2200, tags: 5, hashtagsInline: false },
  YOUTUBE: { limit: 5000, tags: 3, hashtagsInline: false },
  THREADS: { limit: 500, tags: 1, hashtagsInline: true },
  PINTEREST: { limit: 500, tags: 4, hashtagsInline: true },
  BLUESKY: { limit: 300, tags: 2, hashtagsInline: true },
  QUORA: { limit: 10000, tags: 0, hashtagsInline: false },
};

function cleanTag(tag: string) {
  const bare = tag.replace(/^#+/, "").replace(/[^\p{L}\p{N}_]/gu, "");
  return bare ? `#${bare}` : "";
}

/** Cut text to fit, at a sentence or word boundary, adding an ellipsis when it had to cut. */
export function fitText(text: string, max: number) {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  if (max <= 1) return clean.slice(0, max);
  const window = clean.slice(0, max - 1);
  const sentence = Math.max(window.lastIndexOf(". "), window.lastIndexOf("! "), window.lastIndexOf("? "), window.lastIndexOf("\n"));
  if (sentence > max * 0.5) return window.slice(0, sentence + 1).trim();
  const space = window.lastIndexOf(" ");
  return `${(space > max * 0.5 ? window.slice(0, space) : window).trim()}…`;
}

export function captionFor(platform: SocialPlatform, caption: string, hashtags: string[]) {
  const rule = RULES[platform];
  const tags = Array.from(new Set(hashtags.map(cleanTag).filter(Boolean))).slice(0, rule.tags);
  const tagLine = tags.join(" ");
  const separator = rule.hashtagsInline ? " " : "\n\n";
  const room = tagLine ? rule.limit - tagLine.length - separator.length : rule.limit;
  if (room < 40) return fitText(caption, rule.limit);
  const body = fitText(caption, room);
  return tagLine ? `${body}${separator}${tagLine}` : body;
}

/** YouTube titles are capped at 100 characters. */
export function youtubeTitle(title: string) {
  return fitText(title.replace(/\s+/g, " "), 100);
}
