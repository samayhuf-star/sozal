/** Pure composer rules for auto hashtags and per-network fitting (unit tested). Nothing here overwrites typed text. */
import { addHashtags, countHashtags, extractHashtags } from "@/lib/hashtags";
import { captionLimitOf, fitCaptionForPlatform, isMicroblog, MAX_TAGS, MIN_TAGS, withHashtags } from "@/lib/social-copy/platform";
import { weightedLength } from "@/lib/social-copy/weight";

export type CopySuggestion = { description: string; hashtags: string[] };

/** True when the caption has fewer hashtags than the 7 a post should carry. */
export function needsHashtags(caption: string) {
  return countHashtags(caption) < MIN_TAGS;
}

/**
 * Apply a suggestion to the caption. An empty caption becomes description + tags. A typed caption keeps every
 * word it has: only missing hashtags are appended, up to 8 in total. `changed` is false when nothing was added.
 */
export function applySuggestion(caption: string, suggestion: CopySuggestion, options: { descriptionIfEmpty?: boolean } = {}) {
  const withDescription = options.descriptionIfEmpty !== false;
  if (!caption.trim()) {
    const text = withDescription ? withHashtags(suggestion.description, suggestion.hashtags.slice(0, MAX_TAGS)) : "";
    return { text: text || caption, changed: Boolean(text), added: extractHashtags(text) };
  }
  if (!needsHashtags(caption)) return { text: caption, changed: false, added: [] as string[] };
  const result = addHashtags(caption, suggestion.hashtags, MAX_TAGS);
  return { text: result.added.length ? result.text : caption, changed: result.added.length > 0, added: result.added };
}

/** Auto-fill after a video upload only when the user has typed nothing. */
export function shouldAutoFill(input: { caption: string; title?: string; uploadedVideo: boolean }) {
  return input.uploadedVideo && !input.caption.trim();
}

export type OverrideAccount = { id: string; platform: string };

/**
 * Per-account overrides to send. X and Bluesky get a fitted override when the caption would not fit; Quora gets
 * one without hashtags. An override the user wrote (not blank and not what we wrote last time) is never touched.
 * `auto` remembers what we wrote so the next call can tell the difference.
 */
export function fitOverrides(input: {
  caption: string;
  accounts: OverrideAccount[];
  overrides: Record<string, string>;
  auto: Record<string, string>;
}) {
  const overrides = { ...input.overrides };
  const auto = { ...input.auto };
  for (const account of input.accounts) {
    const current = overrides[account.id] ?? "";
    const custom = current.trim() !== "" && current !== auto[account.id];
    if (custom) continue;
    let wanted = "";
    if (account.platform === "QUORA") {
      if (countHashtags(input.caption) > 0) wanted = fitCaptionForPlatform("QUORA", input.caption);
    } else if (isMicroblog(account.platform) && weightedLength(input.caption) > captionLimitOf(account.platform)) {
      wanted = fitCaptionForPlatform(account.platform, input.caption);
    }
    if (wanted) {
      overrides[account.id] = wanted;
      auto[account.id] = wanted;
    } else if (account.id in auto) {
      overrides[account.id] = "";
      delete auto[account.id];
    }
  }
  return { overrides, auto };
}
