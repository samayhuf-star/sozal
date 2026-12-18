/**
 * Brand-aware description + 7-8 distinct hashtags for a post (unit tested).
 * The AI is asked once through writeJson; whatever it returns is cleaned, deduped and topped up
 * deterministically. Any AI failure or timeout falls back to a template. generateSocialCopy never throws.
 */
import { fitText } from "@/lib/autopilot/captions";
import {
  BRAND_TYPE_LABELS,
  brandTagFromName,
  inferBrandType,
  isBrandType,
  selectLinks,
  templateCaption,
  type BrandProfile,
  type BrandType,
} from "@/lib/autopilot/brand-plan";
import { cleanTags, extractHashtags, removeHashtags } from "@/lib/hashtags";
import { MAX_TAGS, MIN_TAGS } from "@/lib/social-copy/platform";

export type CopyBrand = Pick<BrandProfile, "name"> & Partial<Omit<BrandProfile, "name">>;

export type CopyInput = {
  brand: CopyBrand;
  topic?: string | null;
  title?: string | null;
  caption?: string | null;
  mediaFilenames?: string[];
  clip?: { title?: string | null; description?: string | null } | null;
  platforms?: string[];
};

export type SocialCopy = { description: string; hashtags: string[]; source: "ai" | "fallback" };

const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_DESCRIPTION = 900;
const MIN_DESCRIPTION = 30;

/** Tags that say nothing about the post. */
const JUNK = new Set(
  [
    "fyp", "foryou", "foryoupage", "fy", "viral", "trending", "trend", "love", "instagood", "instagram", "follow", "followme", "like", "likeforlike",
    "followforfollow", "l4l", "f4f", "explore", "explorepage", "post", "posts", "content", "video", "videos", "reels", "reel", "photooftheday", "tbt",
    "cute", "happy", "me", "pic", "picoftheday", "instadaily", "socialmedia", "new", "best", "good", "great", "amazing", "awesome", "hashtag", "hashtags",
  ].map((tag) => tag.toLowerCase()),
);

const STOP = new Set(
  "a an and are as at be but by for from has have how i in into is it its of on or our so that the their this to up us was we what when where which who why will with you your about after all also any can do does done get got just more most new not now one out over than then there these they too use using very via vs".split(" "),
);

const TYPE_TAGS: Record<BrandType, string[]> = {
  YOUTUBE_CHANNEL: ["YouTubeChannel", "WatchNow", "VideoTips", "LearnOnYouTube"],
  VIDEO_SERIES: ["VideoSeries", "WatchNow", "NewEpisode", "BehindTheScenes"],
  COURSE: ["OnlineCourse", "LearnSomethingNew", "SkillBuilding", "StudyTips"],
  SAAS: ["SaaS", "Productivity", "SoftwareTools", "WorkSmarter"],
  MOBILE_APP: ["MobileApp", "AppOfTheDay", "iPhoneApps", "AndroidApps"],
  GYM: ["Fitness", "GymLife", "WorkoutMotivation", "StrongerEveryDay"],
  HOSTEL: ["HostelLife", "BudgetTravel", "BackpackerStays", "TravelCommunity"],
  VILLA: ["VillaStay", "HolidayRental", "VacationVibes", "LuxuryStay"],
  SERVICE: ["SmallBusiness", "ProfessionalServices", "GetHelp", "TrustedService"],
  OTHER: ["SmallBusiness", "SupportLocal", "BehindTheScenes", "BrandStory"],
};

function isJunk(tag: string) {
  const key = tag.toLowerCase();
  return JUNK.has(key) || key.length < 3 || key.length > 30 || /^\d+$/.test(key);
}

/** Clean, drop junk, dedupe case-insensitively. */
export function usableTags(tags: unknown): string[] {
  const list = Array.isArray(tags) ? tags.map(String) : typeof tags === "string" ? tags.split(/[,\s]+/) : [];
  return cleanTags(list).filter((tag) => !isJunk(tag));
}

function camel(word: string) {
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

/** Keyword tags from free text: single words and two-word pairs, longest-meaningful first. */
export function keywordTags(text: string, limit = 6): string[] {
  const words = text
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\.[a-z0-9]{2,4}$/i, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 4 && !STOP.has(word.toLowerCase()) && !/^\d+$/.test(word));
  const out: string[] = [];
  const unique = [...new Set(words.map((word) => word.toLowerCase()))];
  for (let i = 0; i < unique.length - 1 && out.length < 2; i += 1) out.push(camel(unique[i]) + camel(unique[i + 1]));
  for (const word of unique) out.push(camel(word));
  return usableTags(out).slice(0, limit);
}

function brandTypeOf(brand: CopyBrand): BrandType {
  return isBrandType(brand.brandType) ? brand.brandType : inferBrandType(brand as BrandProfile);
}

function brandOwnTags(brand: CopyBrand) {
  return cleanTags([...(brand.brandHashtags ?? []), brandTagFromName(brand.name || "Brand")]).filter((tag) => tag.length >= 2);
}

function textSeeds(input: CopyInput) {
  return [input.topic, input.title, input.clip?.title, input.clip?.description, removeHashtags(input.caption ?? "", extractHashtags(input.caption ?? "")).text, ...(input.mediaFilenames ?? [])]
    .filter((value): value is string => Boolean(value && value.trim()));
}

/**
 * Make a tag list 7-8 long. Keeps the given tags first (AI order), makes sure one brand tag is present, then tops up from
 * brand hashtags, the brand-name tag, topic/title/clip keywords, brand-type tags and finally brand-name combinations.
 */
export function ensureHashtags(given: unknown, input: CopyInput): string[] {
  const brandTags = brandOwnTags(input.brand);
  let tags = usableTags(given).slice(0, MAX_TAGS);
  if (brandTags.length && !tags.some((tag) => brandTags.some((own) => own.toLowerCase() === tag.toLowerCase()))) {
    tags = cleanTags([brandTags[0], ...tags]).slice(0, MAX_TAGS);
  }
  if (tags.length >= MAX_TAGS) return tags;
  const name = brandTagFromName(input.brand.name || "Brand") || "Brand";
  const seeds = textSeeds(input);
  const pools = [
    brandTags.slice(0, 2),
    ...seeds.map((seed) => keywordTags(seed, 4)),
    TYPE_TAGS[brandTypeOf(input.brand)],
    brandTags.slice(2),
    [`${name}Tips`, `${name}Community`, `${name}Updates`, `${name}Official`, `Daily${name}`, `${name}Story`, `${name}Today`, `${name}Life`],
  ];
  for (const pool of pools) {
    for (const tag of usableTags(pool)) {
      if (tags.length >= MAX_TAGS) return tags;
      if (!tags.some((have) => have.toLowerCase() === tag.toLowerCase())) tags.push(tag);
    }
  }
  // Last resort (e.g. an unusable brand name): numbered generic tags so the 7 minimum always holds.
  for (let n = 1; tags.length < MIN_TAGS; n += 1) {
    const tag = `${name}Post${n}`;
    if (!tags.some((have) => have.toLowerCase() === tag.toLowerCase())) tags.push(tag);
  }
  return tags;
}

function plainText(text: string) {
  return removeHashtags(text, extractHashtags(text)).text.replace(/\s+\n/g, "\n").trim();
}

/** Brand-facts template description (no AI). */
export function fallbackDescription(input: CopyInput) {
  const own = plainText(input.clip?.description ?? "") || plainText(input.caption ?? "");
  if (own.length >= MIN_DESCRIPTION) return fitText(own, MAX_DESCRIPTION);
  const type = brandTypeOf(input.brand);
  const base = templateCaption(input.brand as BrandProfile, type, selectLinks(input.brand as BrandProfile, type), 0);
  const subject = (input.topic || input.clip?.title || input.title || "").trim();
  const lead = subject ? `${subject.replace(/[.!?\s]+$/, "")}. ` : "";
  return fitText(`${lead}${own ? `${own} ` : ""}${base}`, MAX_DESCRIPTION);
}

export function fallbackCopy(input: CopyInput): SocialCopy {
  return { description: fallbackDescription(input), hashtags: ensureHashtags([], input), source: "fallback" };
}

export function buildCopyPrompt(input: CopyInput) {
  const { brand } = input;
  const type = brandTypeOf(brand);
  const props = (brand.valueProps ?? "").split(/\n+/).map((line) => line.replace(/^[-*•\s]+/, "").trim()).filter(Boolean);
  const facts = [
    `Brand: ${brand.name}`,
    `Type: ${BRAND_TYPE_LABELS[type]}`,
    brand.tagline ? `Tagline: ${brand.tagline}` : "",
    props.length ? `What it offers:\n${props.map((line) => `- ${line}`).join("\n")}` : "",
    brand.brandHashtags?.length ? `The brand's own hashtags: ${cleanTags(brand.brandHashtags).map((tag) => `#${tag}`).join(" ")}` : "",
    brand.notes ? `Owner notes: ${brand.notes}` : "",
  ].filter(Boolean);
  const post = [
    input.topic ? `Topic: ${input.topic}` : "",
    input.title ? `Title: ${input.title}` : "",
    input.caption?.trim() ? `Caption the user already wrote: ${plainText(input.caption).slice(0, 600)}` : "",
    input.clip?.title ? `Video clip title: ${input.clip.title}` : "",
    input.clip?.description ? `Video clip text: ${plainText(input.clip.description).slice(0, 600)}` : "",
    input.mediaFilenames?.length ? `Video/file names: ${input.mediaFilenames.slice(0, 4).join(", ")}` : "",
    input.platforms?.length ? `Going to: ${input.platforms.join(", ")}` : "",
  ].filter(Boolean);
  return `You write social post copy for one brand. Be specific and use only the facts below.
${facts.join("\n")}

About this post:
${post.join("\n") || "(nothing yet: write something on-brand from the facts above)"}

Write:
- description: 2-4 short sentences in plain English: a relevant hook, one piece of value or context about this post, and a clear call to action. No hashtags, no links, no emoji spam, no invented numbers, prices or quotes.
- hashtags: exactly 8 distinct hashtags as CamelCase words without spaces and without the # sign. 1-2 are brand tags, the rest are specific to this topic and video. Mix broad and niche tags, most relevant first. Never use generic tags like fyp, viral, love or follow.

Return JSON only: {"description":"","hashtags":["","","","","","","",""]}`;
}

type Writer = (prompt: string) => Promise<unknown>;

async function defaultWriter(prompt: string): Promise<unknown> {
  // Loaded on demand so the pure helpers above can be unit tested without the server-only AI module.
  const ai = await import("@/lib/autopilot/ai");
  if (ai.autopilotMock()) throw new Error("AI is off in test mode");
  return ai.writeJson<unknown>(prompt);
}

/** Clean what the model returned into a finished copy, or null when it is unusable. */
export function finishCopy(raw: unknown, input: CopyInput): SocialCopy | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as { description?: unknown; caption?: unknown; hashtags?: unknown };
  const text = plainText(String(data.description ?? data.caption ?? ""));
  const hasText = text.length >= MIN_DESCRIPTION;
  const given = usableTags(data.hashtags);
  if (!hasText && given.length === 0) return null;
  return {
    description: hasText ? fitText(text, MAX_DESCRIPTION) : fallbackDescription(input),
    hashtags: ensureHashtags(given, input),
    source: "ai",
  };
}

/**
 * Relevant description plus 7-8 distinct hashtags. Never throws and never waits longer than `timeoutMs`:
 * saving, scheduling and publishing must not depend on the AI.
 */
export async function generateSocialCopy(input: CopyInput, options: { write?: Writer; timeoutMs?: number } = {}): Promise<SocialCopy> {
  try {
    const write = options.write ?? defaultWriter;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    });
    try {
      const raw = await Promise.race([write(buildCopyPrompt(input)), timeout]);
      const done = finishCopy(raw, input);
      if (done) return done;
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch {
    // fall through to the template
  }
  try {
    return fallbackCopy(input);
  } catch {
    const name = brandTagFromName(input.brand?.name || "Brand") || "Brand";
    return {
      description: `${input.brand?.name ?? "Our brand"}: new post. Check it out today.`,
      hashtags: ensureHashtags([], { brand: { name } }),
      source: "fallback",
    };
  }
}
