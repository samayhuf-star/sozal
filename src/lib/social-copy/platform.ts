/**
 * Per-network copy from one description and one tag list (pure, unit tested).
 * Rich networks carry all 7-8 hashtags. X and Bluesky are short: they carry as many top tags as fit
 * (target 2) and the weighted length is always within the limit. Quora gets none.
 */
import { extractHashtags, cleanTags, removeHashtags } from "@/lib/hashtags";
import { platformById } from "@/lib/platforms";
import { tappableCaption } from "@/lib/social-copy/links";
import { truncateWeighted, weightedLength } from "@/lib/social-copy/weight";

export const MIN_TAGS = 7;
export const MAX_TAGS = 8;
/** Short-form networks where tags are fit-based, not counted. */
export const MICROBLOG = new Set(["X", "BLUESKY"]);
const MICRO_TARGET_TAGS = 2;
const MIN_BODY = 40;

export function captionLimitOf(platform: string) {
  return platformById(platform)?.captionLimit ?? 2000;
}

export function isMicroblog(platform: string) {
  return MICROBLOG.has(platform);
}

/** The tags this network should carry, from a list of most-relevant-first tags. */
export function tagsForPlatform(platform: string, hashtags: string[]) {
  if (platform === "QUORA") return [];
  const clean = cleanTags(hashtags);
  return clean.slice(0, isMicroblog(platform) ? MICRO_TARGET_TAGS : MAX_TAGS);
}

const lengthOf = (value: string) => value.length;

function tagLine(tags: string[]) {
  return tags.map((tag) => `#${tag}`).join(" ");
}

/** `description` + a blank line + the hashtags. */
export function withHashtags(description: string, hashtags: string[]) {
  const body = description.trim();
  const line = tagLine(cleanTags(hashtags));
  return [body, line].filter(Boolean).join("\n\n");
}

/** Build a caption from body and tags for one network, within its limit. Never throws. */
function compose(platform: string, body: string, tags: string[]) {
  const limit = captionLimitOf(platform);
  const micro = isMicroblog(platform);
  const weigh = micro ? weightedLength : lengthOf;
  const text = body.trim();
  const wanted = tagsForPlatform(platform, tags);
  if (wanted.length === 0) return truncateWeighted(text, limit, weigh);
  // Drop trailing tags (never the hook) until the body keeps room for at least MIN_BODY characters.
  const floor = micro ? 0 : Math.min(MIN_TAGS, wanted.length);
  for (let count = wanted.length; count >= floor; count -= 1) {
    const line = tagLine(wanted.slice(0, count));
    const room = limit - weigh(line) - (text && line ? 2 : 0);
    if (!text) return truncateWeighted(line, limit, weigh);
    if (room >= Math.min(MIN_BODY, weigh(text))) {
      return [truncateWeighted(text, room, weigh), line].filter(Boolean).join("\n\n");
    }
  }
  return truncateWeighted(micro ? text : withHashtags(text, wanted), limit, weigh);
}

/**
 * Caption for one network from the description and tags.
 * With `existingOverride`, a custom text the user wrote is kept as is when it already fits.
 */
export function platformCopy(platform: string, input: { description: string; hashtags: string[]; existingOverride?: string | null }) {
  try {
    const existing = input.existingOverride?.trim();
    if (existing) return fitCaptionForPlatform(platform, existing, input.hashtags);
    return compose(platform, removeHashtags(input.description, extractHashtags(input.description)).text, input.hashtags);
  } catch {
    return input.description.slice(0, captionLimitOf(platform));
  }
}

/**
 * Fit an existing caption to a network. A caption that already fits is returned untouched (Quora: tags removed).
 * Otherwise the body keeps its opening and loses its tail, and the tags that fit are kept.
 */
export function fitCaptionForPlatform(platform: string, caption: string, extraHashtags: string[] = []) {
  try {
    const limit = captionLimitOf(platform);
    const weigh = isMicroblog(platform) ? weightedLength : lengthOf;
    const text = caption.trim();
    if (platform === "QUORA") {
      const stripped = removeHashtags(text, extractHashtags(text)).text;
      return stripped;
    }
    if (weigh(text) <= limit) return text;
    const tags = extractHashtags(text);
    const body = removeHashtags(text, tags).text;
    return compose(platform, body, cleanTags([...tags, ...extraHashtags]));
  } catch {
    return caption.slice(0, captionLimitOf(platform));
  }
}

/**
 * Publish-time safety net: per-account captions for X and Bluesky targets whose effective caption
 * (override, else the main caption) is over the limit, and for Instagram and TikTok targets whose caption
 * holds a URL nobody could tap there. Nothing is saved; the result is sent as is.
 */
export function publishOverrides<T extends { platform: string; accountId: string; override?: string | null }>(caption: string, targets: T[]) {
  const out: { accountId: string; caption: string }[] = [];
  for (const target of targets) {
    const own = target.override?.trim() ? target.override : null;
    const effective = own ?? caption;
    if (isMicroblog(target.platform) && weightedLength(effective) > captionLimitOf(target.platform)) {
      out.push({ accountId: target.accountId, caption: fitCaptionForPlatform(target.platform, effective) });
    } else {
      const sent = tappableCaption(target.platform, effective);
      if (own || sent !== caption) out.push({ accountId: target.accountId, caption: sent });
    }
  }
  return out;
}
