/**
 * Video Post Score (0-100). Five weighted parts, each with its own score and a plain reason:
 *   Thumbnail 30%  - measured from the image itself (size, 16:9, brightness, contrast, text fit for generated cards)
 *   Title 25%      - length, hook, a keyword up front; template prefixes and repeated openers lose points
 *   Owner rating 20% - the owner's 1-10 rating (when given)
 *   Past performance 15% - how similar past videos did against the channel average (when given)
 *   Description + tags 10% - keyword match, junk or fragment tags are penalised
 * A part with nothing to judge (no rating, no history, an image that was not measured) is left out and the other
 * weights are scaled up to 100%, so the score never pretends to know what it does not. No randomness, no network.
 */
import { resolveAnalysis, scoreThumbnailAnalysis, type ThumbnailAnalysis } from "@/lib/youtube/thumbnail-analysis";

export interface SimilarPerformance {
  /** How many similar past videos the numbers come from. */
  similarCount: number;
  avgViews: number;
  avgLikes?: number | null;
  /** Average views across the channel's videos, the yardstick. */
  channelAvgViews: number;
}

export interface ScoreInput {
  title: string;
  description: string;
  hashtags: string[];
  thumbnailUrl: string | null;
  /** Ignored for scoring: a generated Sozal card is never "custom". Kept so older callers still compile. */
  customThumbnail?: boolean;
  /** Course or series name, when the video belongs to one. */
  course?: string | null;
  /** Measurements of the thumbnail image, taken server-side for this exact `thumbnailUrl`. */
  thumbnailAnalysis?: ThumbnailAnalysis | null;
  /** Titles of the OTHER videos in the same series (not this one), to catch repeated openers. */
  siblingTitles?: string[];
  /** Owner's rating, 1-10. */
  ownerRating?: number | null;
  similarPerformance?: SimilarPerformance | null;
}

export type ScoreKey = "thumbnail" | "title" | "ownerRating" | "performance" | "descriptionTags";

export interface ScoreFactor {
  key: ScoreKey;
  label: string;
  /** Nominal weight, as a percentage of the full score. */
  weight: number;
  /** The weight actually used after leaving out parts that cannot be judged (0 when left out). */
  effectiveWeight: number;
  /** null when the part cannot be judged yet. */
  score: number | null;
  reason: string;
}

export interface VideoScore {
  overall: number;
  factors: ScoreFactor[];
  /**
   * True when neither the owner's rating nor real past performance is known. Then the score is
   * only a guess from text and the image, so it is capped at ESTIMATE_CAP and shown as "Estimate".
   */
  estimate: boolean;
}

/** Highest score a video can get from text and image checks alone, with no rating and no real results. */
export const ESTIMATE_CAP = 80;

export const WEIGHTS: Record<ScoreKey, number> = { thumbnail: 30, title: 25, ownerRating: 20, performance: 15, descriptionTags: 10 };
const LABELS: Record<ScoreKey, string> = { thumbnail: "Thumbnail", title: "Title", ownerRating: "Owner rating", performance: "Past performance", descriptionTags: "Description and tags" };

const clamp = (value: number) => Math.max(0, Math.min(100, Math.round(value)));
const PLACEHOLDER_TITLE = /^(untitled.*|video|episode\s*\d*|part\s*\d+|lesson\s*\d+|.*\(title pending\).*|)$/i;
const STOP = new Set(["the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "your", "you", "is", "are", "how", "why", "what", "my", "this", "that", "it", "at", "by", "from", "per", "via", "vs", "into", "about", "getting", "basics", "starter", "explained", "episode", "part"]);
const FUNCTION_WORDS = new Set([...STOP, "as", "be", "do", "if", "so", "up", "out", "no"]);
const POWER = /\b(how|why|mistakes?|secrets?|vs|stop|never|without|avoid|fix(?:es)?|wrong|truth|worst|best|fail(?:s|ed)?|lose|losing|waste|myths?|proven|really)\b/i;
const TEMPLATE_PREFIX = /^\s*(?:ep(?:isode)?\.?\s*\d+\s*[:\-–—.)]|part\s*\d+\s*[:\-–—]|lesson\s*\d+\s*[:\-–—]|day\s*\d+\s*[:\-–—]|[^:#]{2,40}\s#\d+\s*[:\-–—])/i;
const TEMPLATE_SUFFIX = /\((?:ep(?:isode)?\.?\s*\d+|part\s*\d+)\)\s*$/i;

export function isPlaceholderTitle(title: string): boolean {
  return PLACEHOLDER_TITLE.test(title.trim());
}

export function hasTemplateAffix(title: string): boolean {
  return TEMPLATE_PREFIX.test(title) || TEMPLATE_SUFFIX.test(title);
}

/** The title without a series prefix like "Ep 3:" or "Pay-Per-Call #3:" or a "(Ep 3)" tail. */
export function stripTemplateAffix(title: string): string {
  return title.replace(TEMPLATE_PREFIX, "").replace(TEMPLATE_SUFFIX, "").replace(/\s+/g, " ").trim();
}

export function normalizeTag(tag: string): string | null {
  const cleaned = tag.trim().replace(/^#+/, "").replace(/\s+/g, "");
  return /^[\p{L}\p{N}_]{2,30}$/u.test(cleaned) ? cleaned : null;
}

/** Unique, valid hashtags from free text like "#seo, ai #seo" (without the #). */
export function parseHashtagInput(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[\s,]+/)) {
    const tag = normalizeTag(raw);
    if (tag && !out.some((existing) => existing.toLowerCase() === tag.toLowerCase())) out.push(tag);
  }
  return out;
}

function words(text: string) {
  return text.toLowerCase().split(/[^\p{L}\p{N}']+/u).filter(Boolean);
}

const keywordsOf = (text: string) => words(text).filter((word) => word.length >= 4 && !STOP.has(word) && !/^\d+$/.test(word));

/**
 * A tag is junk when it is not a real topic: too short, only digits, or a word-run cut out of a phrase in the title or
 * course ("PayPer" and "PerCall" from "Pay-Per-Call", or a run that starts or ends on a filler word like "per").
 */
export function isJunkTag(tag: string, context: string[]): boolean {
  const lower = tag.toLowerCase();
  if (lower.length < 3 || /^\d+$/.test(lower)) return true;
  for (const phrase of context) {
    const tokens = phrase.split(/\s+/).filter(Boolean);
    // Flatten to words, remembering which hyphenated compound each word came from.
    const flat: Array<{ word: string; group: number; groupSize: number }> = [];
    tokens.forEach((token, group) => {
      const parts = token.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      for (const part of parts) flat.push({ word: part.toLowerCase(), group, groupSize: token.includes("-") ? parts.length : 1 });
    });
    for (let i = 0; i < flat.length; i += 1) {
      let joined = "";
      for (let j = i; j < flat.length; j += 1) {
        joined += flat[j].word;
        if (joined.length > lower.length) break;
        if (j === i || joined !== lower) continue;
        const run = flat.slice(i, j + 1);
        const cutCompound = run.some((item) => {
          if (item.groupSize < 2) return false;
          return run.filter((other) => other.group === item.group).length < item.groupSize;
        });
        if (cutCompound || FUNCTION_WORDS.has(run[0].word) || FUNCTION_WORDS.has(run[run.length - 1].word)) return true;
      }
    }
  }
  return false;
}

function make(key: ScoreKey, score: number | null, reason: string): ScoreFactor {
  return { key, label: LABELS[key], weight: WEIGHTS[key], effectiveWeight: 0, score, reason };
}

function scoreThumbnail(input: ScoreInput): ScoreFactor {
  const result = scoreThumbnailAnalysis(resolveAnalysis(input.thumbnailUrl, input.thumbnailAnalysis));
  return make("thumbnail", result.score === null ? null : clamp(result.score), result.reason);
}

function referenceKeywords(input: ScoreInput): Set<string> {
  return new Set([...input.hashtags.flatMap((tag) => keywordsOf(tag.replace(/([a-z])([A-Z])/g, "$1 $2"))), ...keywordsOf(input.course ?? ""), ...keywordsOf(input.description.slice(0, 400))]);
}

const openerOf = (title: string) => words(stripTemplateAffix(title)).slice(0, 3).join(" ");

export function scoreTitle(input: ScoreInput): ScoreFactor {
  const title = input.title.trim();
  if (isPlaceholderTitle(title)) return make("title", 0, "Placeholder title. Write the real title.");
  const core = stripTemplateAffix(title) || title;
  const length = core.length;
  const lengthPts = length >= 40 && length <= 70 ? 35 : (length >= 30 && length < 40) || (length > 70 && length <= 85) ? 25 : (length >= 20 && length < 30) || (length > 85 && length <= 100) ? 12 : 4;
  let hookPts = 0;
  if (/\?/.test(core)) hookPts += 10;
  if (/\d/.test(core)) hookPts += 8;
  if (POWER.test(core)) hookPts += 10;
  if (/[:—–]/.test(core)) hookPts += 5;
  if (/\b(you|your|you're)\b/i.test(core)) hookPts += 5;
  hookPts = Math.min(25, hookPts);
  const contentWords = words(core).filter((word) => !STOP.has(word));
  const front = contentWords.slice(0, 3);
  const reference = referenceKeywords(input);
  let keywordPts: number;
  let keywordNote: string;
  if (reference.size === 0) {
    keywordPts = contentWords.length >= 2 ? 8 : 0;
    keywordNote = "no description, tags or course to check the keyword against";
  } else if (front.some((word) => reference.has(word))) {
    keywordPts = 20;
    keywordNote = "main keyword is at the front";
  } else if (contentWords.some((word) => reference.has(word))) {
    keywordPts = 10;
    keywordNote = "keyword appears but not at the front";
  } else {
    keywordPts = 0;
    keywordNote = "no keyword from the description, tags or course in the title";
  }
  const count = words(core).length;
  const clarityPts = count >= 4 && count <= 12 ? 20 : count >= 3 ? 12 : 4;
  let score = lengthPts + hookPts + keywordPts + clarityPts;
  const notes: string[] = [`${length} characters${lengthPts === 35 ? " (ideal 40-70)" : " (aim for 40-70)"}`, hookPts >= 15 ? "strong hook" : hookPts > 0 ? "some hook" : "no hook (question, number, 'how/why/mistake')", keywordNote];
  if (hasTemplateAffix(title)) {
    score -= 25;
    notes.push("-25 for a template prefix/suffix like 'Ep 3:' or '(Ep 3)'");
  }
  const mine = openerOf(title);
  const others = (input.siblingTitles ?? []).filter((other) => other.trim());
  if (others.some((other) => other.trim().toLowerCase() === title.toLowerCase())) {
    score -= 30;
    notes.push("-30 for the same title as another video");
  } else {
    const shared = mine ? others.filter((other) => openerOf(other) === mine).length : 0;
    if (shared >= 2) {
      score -= 15;
      notes.push(`-15 because ${shared} other videos open with "${mine}"`);
    } else if (shared === 1) {
      score -= 8;
      notes.push(`-8 because another video opens with "${mine}"`);
    }
  }
  return make("title", clamp(score), notes.join("; ") + ".");
}

function scoreOwnerRating(input: ScoreInput): ScoreFactor {
  const rating = input.ownerRating;
  if (rating === null || rating === undefined || !Number.isFinite(rating) || rating < 1 || rating > 10) return make("ownerRating", null, "No owner rating yet, so this part is left out and the others count for more.");
  return make("ownerRating", clamp(rating * 10), `Owner rated it ${rating}/10.`);
}

function scorePerformance(input: ScoreInput): ScoreFactor {
  const perf = input.similarPerformance;
  if (!perf) return make("performance", null, "No data on similar past videos yet, so this part is left out.");
  if (perf.similarCount < 3) return make("performance", null, `Only ${perf.similarCount} similar past video${perf.similarCount === 1 ? "" : "s"} (need 3), so this part is left out.`);
  if (!(perf.channelAvgViews > 0) || !(perf.avgViews >= 0)) return make("performance", null, "The channel average is not available, so this part is left out.");
  const ratio = perf.avgViews / perf.channelAvgViews;
  const viewsScore = clamp(50 * ratio);
  let score = viewsScore;
  let note = `Similar videos get ${ratio.toFixed(2)}x the channel's average views (${perf.similarCount} videos)`;
  if (perf.avgLikes !== null && perf.avgLikes !== undefined && perf.avgViews > 0) {
    const rate = perf.avgLikes / perf.avgViews;
    score = 0.7 * viewsScore + 0.3 * clamp((rate / 0.06) * 100);
    note += `, ${(rate * 100).toFixed(1)}% like rate`;
  }
  return make("performance", clamp(score), note + ".");
}

function scoreDescriptionTags(input: ScoreInput): ScoreFactor {
  const text = input.description.trim();
  const titleKeys = [...new Set(keywordsOf(stripTemplateAffix(input.title) || input.title))];
  const notes: string[] = [];
  let descPts = 0;
  if (!text) notes.push("no description");
  else {
    const lengthPts = text.length >= 300 ? 20 : text.length >= 150 ? 14 : text.length >= 60 ? 8 : 3;
    const lower = text.toLowerCase();
    const hit = titleKeys.filter((word) => lower.includes(word)).length;
    const keyPts = titleKeys.length ? Math.round((hit / titleKeys.length) * 30) : 0;
    descPts = lengthPts + keyPts;
    notes.push(`description ${text.length} characters, ${hit}/${titleKeys.length} title keywords`);
  }
  const normalized = input.hashtags.map((tag) => normalizeTag(tag));
  const valid = normalized.filter((tag): tag is string => Boolean(tag));
  const unique = valid.filter((tag, index) => valid.findIndex((other) => other.toLowerCase() === tag.toLowerCase()) === index);
  const context = [input.title, stripTemplateAffix(input.title), input.course ?? ""].filter(Boolean);
  const junk = unique.filter((tag) => isJunkTag(tag, context));
  const good = unique.filter((tag) => !junk.includes(tag));
  let tagPts = 0;
  if (input.hashtags.length === 0) notes.push("no tags");
  else {
    const haystack = (input.title + " " + input.description + " " + (input.course ?? "")).toLowerCase();
    const relevant = good.filter((tag) => haystack.includes(tag.toLowerCase().slice(0, Math.max(4, Math.min(tag.length, 6))))).length;
    const countPts = good.length >= 3 && good.length <= 8 ? 20 : good.length >= 1 && good.length < 3 ? 10 : good.length > 8 ? 10 : 0;
    const relPts = good.length ? Math.round((relevant / good.length) * 30) : 0;
    tagPts = Math.max(0, countPts + relPts - junk.length * 10 - (valid.length - unique.length) * 5);
    notes.push(`${good.length} usable tag${good.length === 1 ? "" : "s"}`);
    if (junk.length) notes.push(`junk/fragment tags: ${junk.map((tag) => "#" + tag).join(" ")}`);
    if (valid.length > unique.length) notes.push("duplicate tags");
  }
  return make("descriptionTags", clamp(descPts + tagPts), notes.join("; ") + ".");
}

export function scoreVideoPost(input: ScoreInput): VideoScore {
  const parts = [scoreThumbnail(input), scoreTitle(input), scoreOwnerRating(input), scorePerformance(input), scoreDescriptionTags(input)];
  const available = parts.filter((part) => part.score !== null);
  const totalWeight = available.reduce((total, part) => total + part.weight, 0);
  const factors = parts.map((part) => ({ ...part, effectiveWeight: part.score === null || totalWeight === 0 ? 0 : Math.round((part.weight / totalWeight) * 1000) / 10 }));
  const raw = totalWeight === 0 ? 0 : clamp(available.reduce((total, part) => total + (part.score as number) * part.weight, 0) / totalWeight);
  // Text and image checks can be satisfied by rewriting; only a person's rating or real views prove a
  // video is good. Without either, never claim more than ESTIMATE_CAP.
  const estimate = !available.some((part) => part.key === "ownerRating" || part.key === "performance");
  const overall = estimate ? Math.min(raw, ESTIMATE_CAP) : raw;
  return { overall, factors, estimate };
}
