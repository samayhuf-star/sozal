/**
 * Video optimizer. It fixes only things that are really wrong and reports the real before/after score:
 *  - a series prefix or tail on the title ("Ep 3:", "Pay-Per-Call #3:", "(Ep 3)") is removed, no words are added;
 *  - junk, fragment and duplicate hashtags are removed, and real topic tags are added when fewer than 3 are left;
 *  - an empty description gets a one-line summary built from facts it already has (title, course, episode);
 *  - a missing thumbnail gets a Sozal title card, and a title card is redrawn when its title changed.
 * It never replaces an uploaded thumbnail and never writes copy that promises content the video may not have.
 * Anything it cannot fix (a dark or flat image, a weak title) is listed in `advice` for a person.
 * Deterministic and offline, so it is fast, free and unit tested.
 */
import { hasTemplateAffix, isJunkTag, isPlaceholderTitle, normalizeTag, scoreVideoPost, stripTemplateAffix, type ScoreInput } from "@/lib/youtube/post-score";
import { isGeneratedThumbUrl, resolveAnalysis, scoreThumbnailAnalysis, type ThumbnailAnalysis } from "@/lib/youtube/thumbnail-analysis";

/** A score at or above this reads as good in the UI. The optimizer does not try to reach it. */
export const TARGET_SCORE = 90;

export interface OptimizeInput {
  title: string;
  description: string;
  hashtags: string[];
  thumbnailUrl: string | null;
  customThumbnail: boolean;
  course: string | null;
  episodeNumber: number | null;
  /** Real posts keep the video's own frame: the title card is not sent to YouTube. */
  keepThumbnail?: boolean;
  /** Measurements of the current thumbnail image, when it has been fetched. */
  thumbnailAnalysis?: ThumbnailAnalysis | null;
  siblingTitles?: string[];
  ownerRating?: number | null;
  similarPerformance?: ScoreInput["similarPerformance"];
}

export interface OptimizeResult {
  title: string;
  description: string;
  hashtags: string[];
  thumbnailUrl: string;
  before: number;
  after: number;
  /** Plain-English list of what changed, shown on the card. */
  changes: string[];
  /** What is still weak and needs a person (not changed by the optimizer). */
  advice: string[];
}

const STOP = new Set(["the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "your", "you", "is", "are", "how", "why", "what", "my", "this", "that", "it", "at", "by", "from", "per", "via", "vs", "into", "about", "getting", "starter", "basics", "explained"]);

const cap = (word: string) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
const cleanCourse = (course: string | null) => (course && course.trim() && course.trim() !== "—" ? course.trim() : null);

/** Short course label, e.g. "Pay-Per-Call Starter" -> "Pay-Per-Call". */
function shortCourse(course: string) {
  const parts = course.split(/\s+/);
  return parts.length > 1 && /^(starter|basics|course|masterclass|bootcamp|101)$/i.test(parts[parts.length - 1]) ? parts.slice(0, -1).join(" ") : course;
}

export function optimizeTitle(title: string): string {
  const base = title.trim();
  if (isPlaceholderTitle(base) || !hasTemplateAffix(base)) return base;
  const stripped = stripTemplateAffix(base);
  return stripped.length >= 4 && !isPlaceholderTitle(stripped) ? stripped : base;
}

/** A one-line summary from facts we already have. Never claims what the video teaches. */
export function optimizeDescription(title: string, existing: string, course: string | null, episode: number | null): string {
  if (existing.trim()) return existing.trim();
  const c = cleanCourse(course);
  const plain = stripTemplateAffix(title).replace(/[.!?]+$/, "");
  if (isPlaceholderTitle(plain)) return "";
  return episode !== null && c ? `${plain}. Episode ${episode} of the ${c} course.` : c ? `${plain}. Part of the ${c} course.` : `${plain}.`;
}

export function optimizeHashtags(existing: string[], title: string, course: string | null): string[] {
  const c = cleanCourse(course);
  const context = [title, stripTemplateAffix(title), c ?? ""].filter(Boolean);
  const out: string[] = [];
  const add = (raw: string) => {
    const tag = normalizeTag(raw);
    if (tag && tag.length >= 3 && tag.length <= 25 && !isJunkTag(tag, context) && !out.some((t) => t.toLowerCase() === tag.toLowerCase())) out.push(tag);
  };
  for (const tag of existing) add(tag);
  if (out.length >= 3) return out.slice(0, 8);
  if (c) {
    add(shortCourse(c).split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(cap).join(""));
  }
  const tokens = stripTemplateAffix(title).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const isKey = (word: string) => word.length >= 4 && !STOP.has(word.toLowerCase()) && !/^\d+$/.test(word);
  for (let i = 0; i + 1 < tokens.length && out.length < 5; i += 1) if (isKey(tokens[i]) && isKey(tokens[i + 1])) add(cap(tokens[i]) + cap(tokens[i + 1]));
  for (const word of tokens.filter(isKey).sort((a, b) => b.length - a.length)) if (out.length < 5) add(cap(word));
  return out.slice(0, 8);
}

export function thumbnailUrlFor(origin: string, title: string, course: string | null, episode: number | null): string {
  const params = new URLSearchParams({ t: stripTemplateAffix(title).slice(0, 160) || title.slice(0, 160) });
  const c = cleanCourse(course);
  if (c) params.set("c", c.slice(0, 80));
  if (episode !== null) params.set("e", String(episode));
  return origin.replace(/\/$/, "") + "/api/youtube-schedule/thumb?" + params.toString();
}

function scoreInput(value: Pick<OptimizeInput, "title" | "description" | "hashtags" | "thumbnailUrl" | "course" | "thumbnailAnalysis" | "siblingTitles" | "ownerRating" | "similarPerformance">): ScoreInput {
  return { title: value.title, description: value.description, hashtags: value.hashtags, thumbnailUrl: value.thumbnailUrl, course: value.course, thumbnailAnalysis: value.thumbnailAnalysis, siblingTitles: value.siblingTitles, ownerRating: value.ownerRating, similarPerformance: value.similarPerformance };
}

export function optimizeVideo(input: OptimizeInput, origin: string): OptimizeResult {
  const before = scoreVideoPost(scoreInput(input));
  const changes: string[] = [];
  const advice: string[] = [];

  const title = optimizeTitle(input.title);
  if (title !== input.title.trim()) changes.push(`Title: removed the series prefix, "${input.title}" → "${title}"`);

  const description = optimizeDescription(title, input.description, input.course, input.episodeNumber);
  if (description !== input.description.trim()) changes.push(`Description: added a one-line summary from the title and course (${description.length} chars). Write a real description to score higher.`);

  const hashtags = optimizeHashtags(input.hashtags, title, input.course);
  const removed = input.hashtags.filter((tag) => !hashtags.some((t) => t.toLowerCase() === tag.toLowerCase()));
  const added = hashtags.filter((tag) => !input.hashtags.some((t) => t.toLowerCase() === tag.toLowerCase()));
  if (removed.length) changes.push("Hashtags removed (junk, fragment or duplicate): " + removed.map((t) => "#" + t).join(" "));
  if (added.length) changes.push("Hashtags added: " + added.map((t) => "#" + t).join(" "));

  let thumbnailUrl = input.thumbnailUrl ?? "";
  let analysis = input.thumbnailAnalysis ?? null;
  if (!input.keepThumbnail) {
    if (!thumbnailUrl.trim()) {
      thumbnailUrl = thumbnailUrlFor(origin, title, input.course, input.episodeNumber);
      changes.push("Thumbnail: created a 1280x720 Sozal title card (a template, so it scores below a designed image)");
    } else if (isGeneratedThumbUrl(thumbnailUrl) && title !== input.title.trim()) {
      thumbnailUrl = thumbnailUrlFor(origin, title, input.course, input.episodeNumber);
      changes.push("Thumbnail: redrew the title card for the new title");
    }
    if (thumbnailUrl !== (input.thumbnailUrl ?? "")) analysis = null;
  }

  const after = scoreVideoPost(scoreInput({ title, description, hashtags, thumbnailUrl, course: input.course, thumbnailAnalysis: analysis, siblingTitles: input.siblingTitles, ownerRating: input.ownerRating, similarPerformance: input.similarPerformance }));
  const factor = (key: string) => after.factors.find((f) => f.key === key);
  const thumb = scoreThumbnailAnalysis(resolveAnalysis(thumbnailUrl, analysis));
  if (thumb.score !== null && thumb.score < 85) advice.push(isGeneratedThumbUrl(thumbnailUrl) ? "Thumbnail is a template title card. Upload a designed 1280x720 image." : "Thumbnail: " + thumb.reason);
  const titleFactor = factor("title");
  if (titleFactor?.score !== null && titleFactor !== undefined && (titleFactor.score as number) < 70) advice.push("Title: " + titleFactor.reason);
  return { title, description, hashtags, thumbnailUrl, before: before.overall, after: after.overall, changes, advice };
}
