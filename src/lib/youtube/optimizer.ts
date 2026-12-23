/**
 * Video optimizer: improves a video's title, description, hashtags and thumbnail to raise its Post Score (target 90).
 * Deterministic and offline (no AI call), so it is fast, free and unit tested. It keeps the original meaning:
 * the title is only re-framed (episode number, trimmed tail), never replaced with new words.
 */
import { isPlaceholderTitle, normalizeTag, scoreTitle, scoreVideoPost, type ScoreInput } from "@/lib/youtube/post-score";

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
}

const STOP = new Set(["the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "your", "you", "is", "are", "how", "why", "what", "my", "this", "that", "it", "at", "by", "from", "getting", "into", "about", "starter", "basics", "explained"]);

const cap = (word: string) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
const cleanCourse = (course: string | null) => (course && course.trim() && course.trim() !== "—" ? course.trim() : null);

function keywords(text: string): string[] {
  return text
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 4 && word.length <= 20 && !STOP.has(word.toLowerCase()) && !/^\d+$/.test(word));
}

/** Short course label for titles, e.g. "Pay-Per-Call Starter" -> "Pay-Per-Call". */
function shortCourse(course: string) {
  const parts = course.split(/\s+/);
  return parts.length > 1 && /^(starter|basics|course|masterclass|bootcamp|101)$/i.test(parts[parts.length - 1]) ? parts.slice(0, -1).join(" ") : course;
}

export function optimizeTitle(title: string, course: string | null, episode: number | null): string {
  const base = title.trim();
  if (isPlaceholderTitle(base)) return base;
  const trimmed = base.replace(/\s*\([^)]*\)\s*$/, "").trim();
  const roots = [...new Set([base, trimmed].filter(Boolean))];
  const candidates: string[] = [...roots];
  const c = cleanCourse(course);
  for (const root of roots) {
    if (episode !== null) {
      candidates.push(`${root} (Ep ${episode})`, `Ep ${episode}: ${root}`);
      if (c) candidates.push(`${shortCourse(c)} #${episode}: ${root}`, `${shortCourse(c)} Ep ${episode}: ${root}`);
    }
    // No episode number: the title stays as written. Adding "in 5 Steps" or "Step-by-Step Guide" would promise
    // something the video may not contain.
  }
  const scored = candidates
    .filter((candidate) => candidate.length <= 100)
    .map((candidate, index) => ({ candidate, index, score: scoreTitle({ title: candidate, description: "", hashtags: [], thumbnailUrl: null }).score }));
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored[0]?.candidate ?? base;
}

function points(title: string): string[] {
  const phrases = title
    .replace(/^(ep|episode)\s*\d+\s*[:\-–—]\s*/i, "")
    .split(/\s*(?::|,|\(|\)|\s[-–—]\s)\s*/i)
    .map((part) => part.replace(/^(and|or|&)\s+/i, ""))
    .map((part) => part.trim())
    .filter((part) => part.length >= 4);
  return [...new Set(phrases)].slice(0, 3);
}

export function optimizeDescription(title: string, existing: string, course: string | null, episode: number | null): string {
  const c = cleanCourse(course);
  const lines: string[] = [];
  // Hashtags at the end of the text are listed again on the last line, so drop them here.
  const intro = existing.replace(/(?:\s*#[\p{L}\p{N}_]+)+\s*$/u, "").trim();
  if (intro) {
    lines.push(intro);
  } else {
    const plain = title.replace(/^(ep|episode)\s*\d+\s*[:\-–—]\s*/i, "").replace(/^[^:#]+#\d+:\s*/, "").replace(/\s*\((ep|episode)\s*\d+\)$/i, "");
    lines.push(episode !== null && c ? `${plain}. Episode ${episode} of the ${c} course.` : `${plain}.`);
  }
  // Only what the title itself says: never invent takeaways the video may not cover.
  const keyPoints = points(title);
  if (keyPoints.length && !/in this video/i.test(intro)) {
    lines.push("", "In this video you'll learn about:");
    for (const point of keyPoints) lines.push(`- ${point}`);
  }
  lines.push("");
  // Running Optimize again must not repeat lines that are already there.
  if (c && !intro.includes(`Watch the full ${c} playlist`)) lines.push(`Watch the full ${c} playlist in order${episode !== null ? ` (this is episode ${episode})` : ""}.`);
  if (!/\bsubscribe\b/i.test(intro)) lines.push("Subscribe so you don't miss the next episode, and comment your questions below.");
  return lines.join("\n").trim().slice(0, 4900);
}

export function optimizeHashtags(existing: string[], title: string, course: string | null): string[] {
  const out: string[] = [];
  const add = (raw: string) => {
    const tag = normalizeTag(raw);
    if (tag && tag.length >= 3 && tag.length <= 25 && !out.some((t) => t.toLowerCase() === tag.toLowerCase())) out.push(tag);
  };
  for (const tag of existing) add(tag);
  const c = cleanCourse(course);
  if (c) {
    add(shortCourse(c).split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(cap).join(""));
    add(c.split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(cap).join(""));
  }
  // Adjacent key words read as real topics ("Live Offers" -> #LiveOffers); then the longest single key word.
  const tokens = title.replace(/^(ep|episode)\s*\d+\s*[:\-–—]\s*/i, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const isKey = (word: string) => word.length >= 3 && !STOP.has(word.toLowerCase()) && !/^\d+$/.test(word);
  for (let i = 0; i + 1 < tokens.length && out.length < 6; i += 1) if (isKey(tokens[i]) && isKey(tokens[i + 1])) add(cap(tokens[i]) + cap(tokens[i + 1]));
  for (const word of keywords(title).sort((a, b) => b.length - a.length).slice(0, 2)) if (out.length < 7) add(cap(word));
  for (const filler of ["tutorial", "howto", "guide"]) if (out.length < 5) add(filler);
  return out.slice(0, 8);
}

export function thumbnailUrlFor(origin: string, title: string, course: string | null, episode: number | null): string {
  const params = new URLSearchParams({ t: title.slice(0, 120) });
  const c = cleanCourse(course);
  if (c) params.set("c", c.slice(0, 60));
  if (episode !== null) params.set("e", String(episode));
  return origin.replace(/\/$/, "") + "/api/youtube-schedule/thumb?" + params.toString();
}

const asScore = (value: Pick<OptimizeInput, "title" | "description" | "hashtags" | "thumbnailUrl" | "customThumbnail" | "course">): ScoreInput => ({ ...value });

/** Rewrite whatever is holding the score down. Fields that already score 90+ are kept as they are. */
export function optimizeVideo(input: OptimizeInput, origin: string): OptimizeResult {
  const before = scoreVideoPost(asScore(input));
  const factor = (key: string) => before.factors.find((f) => f.key === key)?.score ?? 0;
  const changes: string[] = [];

  let title = input.title;
  if (factor("title") < TARGET_SCORE) {
    const next = optimizeTitle(input.title, input.course, input.episodeNumber);
    if (next !== input.title) {
      title = next;
      changes.push(`Title: "${input.title}" → "${next}"`);
    } else if (isPlaceholderTitle(input.title)) {
      changes.push("Title is a placeholder. Write the real title by hand.");
    }
  }

  let description = input.description;
  if (factor("description") < TARGET_SCORE || factor("audience") < TARGET_SCORE || factor("topic") < TARGET_SCORE) {
    const next = optimizeDescription(title, input.description, input.course, input.episodeNumber);
    if (next !== input.description.trim()) {
      description = next;
      changes.push(input.description.trim() ? `Description: added topics and a call to action (${next.length} chars)` : `Description: written (${next.length} chars, topics + call to action)`);
    }
  }

  let hashtags = input.hashtags;
  // Three or more tags were chosen on purpose: guessing extra ones from the title only adds noise.
  if (input.hashtags.length < 3 && factor("hashtags") < TARGET_SCORE) {
    hashtags = optimizeHashtags(input.hashtags, title, input.course);
    const added = hashtags.filter((tag) => !input.hashtags.some((t) => t.toLowerCase() === tag.toLowerCase()));
    if (added.length) changes.push("Hashtags added: " + added.map((t) => "#" + t).join(" "));
  }

  let thumbnailUrl = input.thumbnailUrl ?? "";
  let customThumbnail = input.customThumbnail;
  if (!input.keepThumbnail && (factor("thumbnail") < TARGET_SCORE || title !== input.title)) {
    thumbnailUrl = thumbnailUrlFor(origin, title, input.course, input.episodeNumber);
    customThumbnail = true;
    changes.push(input.thumbnailUrl ? "Thumbnail: replaced with a 1280x720 title card" : "Thumbnail: created a 1280x720 title card");
  }

  const after = scoreVideoPost(asScore({ title, description, hashtags, thumbnailUrl, customThumbnail, course: input.course }));
  return { title, description, hashtags, thumbnailUrl, before: before.overall, after: after.overall, changes };
}
