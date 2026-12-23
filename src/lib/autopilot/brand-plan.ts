/**
 * Brand-aware planning for the high-value generator (pure, unit tested):
 * brand type inference, which link a post carries and where, hashtags per network,
 * per-platform caption variants, and the caption quality gate.
 */
import { fitText } from "@/lib/autopilot/captions";
import { cleanTags, hashtagLimit, normalizeTag } from "@/lib/hashtags";
import { PLATFORMS } from "@/lib/platforms";
import { fitCaptionForPlatform } from "@/lib/social-copy/platform";
import { truncateWeighted, weightedLength } from "@/lib/social-copy/weight";

export const BRAND_TYPES = ["YOUTUBE_CHANNEL", "VIDEO_SERIES", "COURSE", "SAAS", "MOBILE_APP", "GYM", "HOSTEL", "VILLA", "SERVICE", "OTHER"] as const;
export type BrandType = (typeof BRAND_TYPES)[number];

export const BRAND_TYPE_LABELS: Record<BrandType, string> = {
  YOUTUBE_CHANNEL: "YouTube channel",
  VIDEO_SERIES: "Video series",
  COURSE: "Course",
  SAAS: "Software / website",
  MOBILE_APP: "Mobile app",
  GYM: "Gym",
  HOSTEL: "Hostel",
  VILLA: "Villa / stay",
  SERVICE: "Service",
  OTHER: "Other",
};

export function isBrandType(value: unknown): value is BrandType {
  return typeof value === "string" && (BRAND_TYPES as readonly string[]).includes(value);
}

export type BrandProfile = {
  name: string;
  brandType?: string | null;
  primaryUrl?: string | null;
  appStoreUrl?: string | null;
  playStoreUrl?: string | null;
  youtubeChannelUrl?: string | null;
  mainVideoUrl?: string | null;
  courseUrl?: string | null;
  bookingUrl?: string | null;
  brandHashtags?: string[] | null;
  tagline?: string | null;
  valueProps?: string | null;
  /** Free text the owner typed into Autopilot ("about the brand"). */
  notes?: string | null;
  /** Networks with a connected account, e.g. ["INSTAGRAM", "YOUTUBE"]. */
  connectedPlatforms?: string[];
};

const has = (value: string | null | undefined) => Boolean(value && value.trim());

/** The stored type, or one inferred from links, connected accounts and the brand's own words. */
export function inferBrandType(profile: BrandProfile): BrandType {
  if (isBrandType(profile.brandType)) return profile.brandType;
  if (has(profile.appStoreUrl) || has(profile.playStoreUrl)) return "MOBILE_APP";
  if (has(profile.courseUrl)) return "COURSE";
  const words = `${profile.name} ${profile.tagline ?? ""} ${profile.notes ?? ""}`.toLowerCase();
  if (/\bgym\b|fitness|crossfit|yoga studio/.test(words)) return "GYM";
  if (/\bhostel\b|backpacker/.test(words)) return "HOSTEL";
  if (/\bvilla\b|homestay|holiday home/.test(words)) return "VILLA";
  if (has(profile.youtubeChannelUrl) || (profile.connectedPlatforms ?? []).includes("YOUTUBE")) return /\bseries\b|\bshow\b|\bepisode/.test(words) ? "VIDEO_SERIES" : "YOUTUBE_CHANNEL";
  if (has(profile.mainVideoUrl)) return "VIDEO_SERIES";
  if (/\bcourse\b|academy|bootcamp|masterclass/.test(words)) return "COURSE";
  if (/\bapp\b|\bios\b|android/.test(words)) return "MOBILE_APP";
  if (/visa|consult|agency|service|clinic|legal|tax/.test(words)) return "SERVICE";
  if (has(profile.bookingUrl)) return "SERVICE";
  if (has(profile.primaryUrl)) return /\bsaas\b|software|platform|tool\b/.test(words) ? "SAAS" : "SERVICE";
  return "OTHER";
}

export type LinkChoice = {
  /** What the link goes to, for the caption: "App Store", "the full video"... */
  label: string;
  /** The links to show (apps can have two). Empty when the brand has none. */
  urls: { label: string; url: string }[];
};

function url(value: string | null | undefined) {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? trimmed : null;
  } catch {
    return null;
  }
}

/**
 * Which link a post should carry. Channels, videos and courses point back at the main video or course;
 * apps at the App Store and Play Store; sites and services at the website; gyms, hostels and villas at booking.
 */
export function selectLinks(profile: BrandProfile, type: BrandType = inferBrandType(profile)): LinkChoice {
  const pick = (...candidates: [string, string | null | undefined][]) => {
    const urls = candidates.flatMap(([label, value]) => {
      const clean = url(value);
      return clean ? [{ label, url: clean }] : [];
    });
    return urls;
  };
  const firstOnly = (items: { label: string; url: string }[]) => items.slice(0, 1);
  switch (type) {
    case "YOUTUBE_CHANNEL":
      return finish("the latest video", firstOnly(pick(["Watch the video", profile.mainVideoUrl], ["Subscribe", profile.youtubeChannelUrl], ["Website", profile.primaryUrl])));
    case "VIDEO_SERIES":
      return finish("the full video", firstOnly(pick(["Watch the full video", profile.mainVideoUrl], ["Watch the series", profile.youtubeChannelUrl], ["Website", profile.primaryUrl])));
    case "COURSE":
      return finish("the course", firstOnly(pick(["Join the course", profile.courseUrl], ["Watch the intro", profile.mainVideoUrl], ["Website", profile.primaryUrl])));
    case "MOBILE_APP": {
      const stores = pick(["iPhone", profile.appStoreUrl], ["Android", profile.playStoreUrl]);
      return finish("the app", stores.length ? stores : firstOnly(pick(["Website", profile.primaryUrl])));
    }
    case "GYM":
    case "HOSTEL":
    case "VILLA":
      return finish("booking", firstOnly(pick(["Book now", profile.bookingUrl], ["Website", profile.primaryUrl])));
    case "SAAS":
    case "SERVICE":
    case "OTHER":
    default:
      return finish("the website", firstOnly(pick(["Website", profile.primaryUrl], ["Book", profile.bookingUrl])));
  }

  function finish(label: string, urls: { label: string; url: string }[]): LinkChoice {
    return { label, urls };
  }
}

// ---------------------------------------------------------------------------------------------
// Hashtags

/** How many hashtags read well on each network (never above the house limit in hashtags.ts). */
export const RECOMMENDED_TAGS: Record<string, number> = {
  INSTAGRAM: 8,
  X: 2,
  LINKEDIN: 8,
  FACEBOOK: 8,
  YOUTUBE: 8,
  TIKTOK: 8,
  TIKTOK_BUSINESS: 8,
  THREADS: 8,
  PINTEREST: 8,
  BLUESKY: 2,
  QUORA: 0,
};

export function brandTagFromName(name: string) {
  return normalizeTag(name.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean).map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(""));
}

/** Brand tags first, then topic tags, deduped, cut to what suits the network. */
export function buildHashtags(platform: string, input: { brand: BrandProfile; topicTags: string[] }) {
  const limit = Math.min(RECOMMENDED_TAGS[platform] ?? 3, hashtagLimit(platform));
  if (limit === 0) return [];
  const brandTags = cleanTags([...(input.brand.brandHashtags ?? []), brandTagFromName(input.brand.name)]);
  const topic = cleanTags(input.topicTags);
  // Keep room for topic tags: one brand tag on the short networks, two on the others.
  const brandSlots = limit <= 2 ? 1 : 2;
  const picked = [...brandTags.slice(0, brandSlots), ...topic];
  return cleanTags([...picked, ...brandTags.slice(brandSlots)]).slice(0, limit);
}

// ---------------------------------------------------------------------------------------------
// Per-platform variants

export type CaptionDraft = {
  /** The caption body: hook, value, CTA. No link, no hashtags. */
  caption: string;
  topicTags: string[];
  title: string;
};

export type PlatformVariant = { caption: string; firstComment?: string };

const LIMITS = new Map<string, number>(PLATFORMS.map((platform) => [platform.id, platform.captionLimit]));
const URL_COST = 23; // X and Bluesky shorten every link to about this many characters.

function linkBlock(links: LinkChoice, multiline: boolean) {
  if (links.urls.length === 0) return "";
  if (links.urls.length === 1) return multiline ? `${links.urls[0].label}: ${links.urls[0].url}` : links.urls[0].url;
  return links.urls.map((item) => `${item.label}: ${item.url}`).join(multiline ? "\n" : " · ");
}

/**
 * One caption per network. Link placement: Instagram and TikTok say "link in bio" (Instagram's link also
 * goes in `firstComment`); YouTube puts it in the description under the text; X, Threads and Bluesky keep
 * the caption short with the link last; LinkedIn, Facebook and Pinterest put it after the text.
 */
export function platformVariant(platform: string, draft: CaptionDraft, brand: BrandProfile, links: LinkChoice): PlatformVariant {
  const limit = LIMITS.get(platform) ?? 2000;
  const tags = buildHashtags(platform, { brand, topicTags: draft.topicTags }).map((tag) => `#${tag}`);
  const tagLine = tags.join(" ");
  const body = draft.caption.trim();
  const finishWith = (parts: string[], reserve = 0) => {
    const tail = parts.filter(Boolean).join("\n\n");
    const room = limit - reserve - (tail ? tail.length + 2 : 0);
    return `${fitText(body, Math.max(40, room))}${tail ? `\n\n${tail}` : ""}`.trim();
  };

  switch (platform) {
    case "INSTAGRAM":
      return {
        caption: finishWith([links.urls.length ? `Link in bio 👆 (${links.label})` : "", tagLine]),
        firstComment: links.urls.length ? linkBlock(links, true) : undefined,
      };
    case "TIKTOK":
    case "TIKTOK_BUSINESS":
      return { caption: finishWith([links.urls.length ? "Link in bio" : "", tagLine]) };
    case "YOUTUBE":
      return { caption: finishWith([linkBlock(links, true), brand.tagline ?? "", tagLine]) };
    case "X":
    case "BLUESKY":
    case "THREADS": {
      const inline = tags.join(" ");
      const link = links.urls[0]?.url ?? "";
      const micro = platform !== "THREADS";
      const weigh = micro ? weightedLength : (value: string) => value.length;
      const reserve = (link ? URL_COST + 1 : 0) + (inline ? weigh(inline) + 1 : 0);
      const text = micro ? truncateWeighted(body, Math.max(40, limit - reserve - 2)) : fitText(body, Math.max(40, limit - reserve - 2));
      const caption = [text, link, inline].filter(Boolean).join(platform === "X" ? " " : "\n").trim();
      return { caption: micro && weightedLength(caption) > limit ? fitCaptionForPlatform(platform, caption) : caption };
    }
    case "LINKEDIN":
    case "FACEBOOK":
    case "PINTEREST":
    default:
      return { caption: finishWith([linkBlock(links, true), tagLine]) };
  }
}

// ---------------------------------------------------------------------------------------------
// Quality gate

/** Phrases that mean the writer had nothing specific to say. */
export const BANNED_PHRASES = [
  "in today's fast-paced world",
  "in today's digital age",
  "unlock the power",
  "unlock your potential",
  "game-changer",
  "game changer",
  "take it to the next level",
  "look no further",
  "elevate your",
  "revolutionize",
  "revolutionise",
  "delve",
  "dive into",
  "in this video we",
  "stay tuned",
  "don't miss out",
  "your go-to",
  "must-have",
  "like never before",
  "supercharge",
  "seamless experience",
  "lorem ipsum",
  "sample post",
  "test mode",
  "click the link below",
];

const CTA_WORDS = /\b(get|download|try|watch|book|join|learn|start|visit|enrol|enroll|see|grab|subscribe|save|reserve|tap|open|claim|check|sign up|install|shop|read)\b/i;

export type QualityContext = {
  brand: BrandProfile;
  /** Extra words that count as naming the product (feature names, topics). */
  terms?: string[];
  minLength?: number;
  maxLength?: number;
};

export type QualityResult = { ok: boolean; problems: string[] };

function significantTokens(text: string) {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length >= 4 && !["with", "from", "your", "this", "that", "app", "the", "and", "for", "official", "studio", "labs"].includes(token));
}

/** Words that count as "this is about the brand": its name, tagline and value-prop vocabulary. */
export function brandTerms(brand: BrandProfile, extra: string[] = []) {
  const set = new Set<string>();
  for (const token of significantTokens(brand.name)) set.add(token);
  set.add(brand.name.toLowerCase().trim());
  for (const token of significantTokens(brand.tagline ?? "")) set.add(token);
  for (const token of significantTokens(brand.valueProps ?? "")) set.add(token);
  for (const term of extra) for (const token of significantTokens(term)) set.add(token);
  return [...set].filter(Boolean);
}

/**
 * Reject generic filler. A caption must be long enough to say something, have no stock phrases, open with a
 * concrete hook, name the brand or product, carry a specific benefit, and ask for one action.
 */
export function checkCaptionQuality(caption: string, context: QualityContext): QualityResult {
  const problems: string[] = [];
  const text = caption.replace(/#[\p{L}\p{N}_]+/gu, "").replace(/https?:\/\/\S+/g, "").trim();
  const lower = text.toLowerCase();
  const min = context.minLength ?? 80;
  const max = context.maxLength ?? 900;
  if (text.length < min) problems.push(`Too short (${text.length} characters, need at least ${min}).`);
  if (text.length > max) problems.push(`Too long (${text.length} characters, keep it under ${max}).`);

  for (const phrase of BANNED_PHRASES) if (lower.includes(phrase)) problems.push(`Generic phrase: "${phrase}".`);
  if (/\[[^\]]+\]|\{\{?[^}]+\}?\}|<[^>]+>/.test(text)) problems.push("Contains an unfilled placeholder.");

  const sentences = text.split(/(?<=[.!?])\s+|\n+/).map((part) => part.trim()).filter(Boolean);
  const hook = sentences[0] ?? "";
  const hookWords = hook.split(/\s+/).filter(Boolean).length;
  if (hookWords < 4) problems.push("The opening line is too short to be a hook.");
  if (hookWords > 24) problems.push("The opening line is too long for a hook.");
  const hookSpecific = /\d/.test(hook) || hook.includes("?") || brandTerms(context.brand, context.terms ?? []).some((term) => hook.toLowerCase().includes(term));
  if (!hookSpecific) problems.push("The opening line should name something specific: a number, a question, or the product.");

  // Naming the brand (or an explicit product term) is required; shared vocabulary like "photos" is not enough.
  const nameTerms = [context.brand.name.toLowerCase().trim(), ...significantTokens(context.brand.name), ...(context.terms ?? []).map((term) => term.toLowerCase())];
  if (!nameTerms.some((term) => term && lower.includes(term))) problems.push(`It never mentions ${context.brand.name} or the product by name.`);

  if (!CTA_WORDS.test(text)) problems.push("There is no call to action (get, try, watch, book, join...).");
  if (new Set(sentences.map((sentence) => sentence.toLowerCase())).size < sentences.length) problems.push("A sentence is repeated.");
  const bodySentences = sentences.slice(1);
  if (bodySentences.length === 0) problems.push("It has a hook but no benefit or detail after it.");

  return { ok: problems.length === 0, problems };
}

/** Retry guidance to feed back to the writer when a caption fails the gate. */
export function qualityFeedback(result: QualityResult) {
  return result.problems.map((problem) => `- ${problem}`).join("\n");
}

// ---------------------------------------------------------------------------------------------
// Prompt and deterministic fallback

export type PromptSlot = { index: number; kind: string; date: string };

function propsOf(brand: BrandProfile) {
  return (brand.valueProps ?? "").split(/\n+/).map((line) => line.replace(/^[-*•\s]+/, "").trim()).filter(Boolean);
}

/**
 * Prompt for one batch. It demands a concrete hook, a specific benefit from the brand's own facts, one CTA, and
 * forbids invented numbers. Failed captions are listed again with the reasons.
 */
export function buildHighValuePrompt(input: { brand: BrandProfile; type: BrandType; links: LinkChoice; slots: PromptSlot[]; recent: string[]; taste?: string; retry?: { index: number; caption: string; problems: string[] }[] }) {
  const { brand, type, links } = input;
  const props = propsOf(brand);
  const facts = [
    `Brand: ${brand.name}`,
    `Type: ${BRAND_TYPE_LABELS[type]}`,
    brand.tagline ? `Tagline: ${brand.tagline}` : "",
    props.length ? `What it offers:\n${props.map((line) => `- ${line}`).join("\n")}` : "",
    brand.notes ? `Owner notes: ${brand.notes}` : "",
    links.urls.length ? `The link people should open (${links.label}): ${links.urls.map((item) => item.url).join(" , ")}` : "No link: do not mention one.",
  ].filter(Boolean);
  const retry = input.retry?.length
    ? `\nThese earlier drafts were rejected. Fix every problem and write them again:\n${input.retry.map((item) => `#${item.index + 1}: "${item.caption.slice(0, 160)}"\n${item.problems.map((p) => `  - ${p}`).join("\n")}`).join("\n")}\n`
    : "";
  return `You write social posts for one brand. Be specific. Use only the facts below.
${facts.join("\n")}

Recent captions (do not repeat their ideas):
${input.recent.slice(0, 12).map((caption) => `- ${caption.slice(0, 100)}`).join("\n") || "- none"}
${retry}${input.taste ? `\n${input.taste}\n` : ""}
Write ${input.slots.length} posts, in this order:
${input.slots.map((slot, n) => `${n + 1}. ${slot.kind === "GIF" ? "GIF (looping, 3-4 punchy frames)" : "Reel (vertical short, 4-5 scenes)"} for ${slot.date}`).join("\n")}

Every caption must:
- open with a concrete hook (a number, a question, or a named problem the product solves), not a greeting;
- state one specific benefit taken from the facts above, and name ${brand.name} or the product;
- end with one clear call to action that fits the link (${links.label});
- be 2-4 short sentences, plain English, no hashtags, no links, no emoji spam.
hashtags: exactly 7-8 distinct hashtags per post, CamelCase, no spaces, no # sign: 1-2 brand tags (${brand.brandHashtags?.length ? brand.brandHashtags.map((tag) => `#${tag.replace(/^#/, "")}`).join(" ") : `#${brandTagFromName(brand.name)}`}) and the rest specific to that post's topic, mixing broad and niche, most relevant first. No generic tags like fyp or viral.
Never use stock phrases such as "unlock the power", "game-changer", "take it to the next level", "in today's fast-paced world".
Never invent statistics, prices, discounts, awards, ratings or customer quotes.
Each scene: heading up to 8 words, body up to 10 words (may be empty). Scene 1 is the hook shown as the thumbnail.

Return JSON: {"posts":[{"topic":"","title":"","hook":"","slides":[{"heading":"","body":""}],"caption":"","hashtags":[""],"cta":""}]}`;
}

/**
 * A caption built only from the brand's own facts. Used when the writer keeps failing the gate (or in test
 * mode), so a draft never ships as filler. Passes the gate by construction when the brand has a name.
 */
export function templateCaption(brand: BrandProfile, type: BrandType, links: LinkChoice, index: number) {
  const props = propsOf(brand);
  const prop = props.length ? props[index % props.length] : (brand.tagline ?? `${brand.name} makes this easier`);
  const hooks: Record<BrandType, string> = {
    YOUTUBE_CHANNEL: `Here is one idea from ${brand.name} you can use today.`,
    VIDEO_SERIES: `Here is the next part of ${brand.name} you can watch today.`,
    COURSE: `Here is one lesson from ${brand.name} you can start today.`,
    SAAS: `Here is one thing ${brand.name} does for you.`,
    MOBILE_APP: `Here is one thing ${brand.name} does on your phone.`,
    GYM: `Here is one reason to train at ${brand.name}.`,
    HOSTEL: `Here is one reason to stay at ${brand.name}.`,
    VILLA: `Here is one reason to stay at ${brand.name}.`,
    SERVICE: `Here is one way ${brand.name} helps you.`,
    OTHER: `Here is one thing ${brand.name} offers.`,
  };
  const cta: Record<BrandType, string> = {
    YOUTUBE_CHANNEL: "Watch it now.",
    VIDEO_SERIES: "Watch the full video now.",
    COURSE: "Join the course today.",
    SAAS: "Try it today.",
    MOBILE_APP: "Download it today.",
    GYM: "Book your visit today.",
    HOSTEL: "Book your stay today.",
    VILLA: "Book your stay today.",
    SERVICE: "Get in touch today.",
    OTHER: "Check it out today.",
  };
  const benefit = /[.!?]$/.test(prop) ? prop : `${prop}.`;
  return `${hooks[type]} ${benefit.charAt(0).toUpperCase()}${benefit.slice(1)} ${cta[type]}`;
}
