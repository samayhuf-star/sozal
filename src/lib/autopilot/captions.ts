import type { SocialPlatform } from "@prisma/client";

import { platformCopy } from "@/lib/social-copy/platform";

/**
 * How each network wants a caption: its length limit. Hashtag counts (7-8 on rich networks, fit-based on
 * X and Bluesky, none on Quora) live in src/lib/social-copy/platform.ts.
 */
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

/** Caption for one network: the text plus its hashtags (7-8 on rich networks, fitted on X and Bluesky). */
export function captionFor(platform: SocialPlatform, caption: string, hashtags: string[]) {
  return platformCopy(platform, { description: caption, hashtags });
}

/** YouTube titles are capped at 100 characters. */
export function youtubeTitle(title: string) {
  return fitText(title.replace(/\s+/g, " "), 100);
}
