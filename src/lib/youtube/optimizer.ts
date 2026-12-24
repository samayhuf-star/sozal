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

const INTENT_WORDS = /\b(how to|guide|tutorial|checklist|setup|set up|tips|mistakes|vs|step|steps|blueprint|framework|roadmap|system|formula|fixes|audit|workflow|strategy|template|stack|explained)\b/i;

/** The author's own opening line, cut at the first dash or full stop ("Build a Full CRM in One Afternoon"). */
export function taglineOf(description: string): string | null {
  const first = (description.split(/\r?\n/).find((line) => line.trim()) ?? "").trim();
  const head = first.split(/\s[—–-]\s|[.!?](?:\s|$)/)[0]?.trim() ?? "";
  return head.length >= 12 && head.length <= 45 && !/^(watch|subscribe|in this video)/i.test(head) ? head : null;
}

export function optimizeTitle(title: string, course: string | null, episode: number | null, tagline: string | null = null): string {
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
    // The author's own tagline after a colon: it adds a hook without promising anything new.
    if (tagline && !root.toLowerCase().includes(tagline.toLowerCase())) candidates.push(`${root}: ${tagline}`);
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
  // Say the format once so search knows what kind of video it is (only when nothing names it yet).
  if (!INTENT_WORDS.test(title) && !INTENT_WORDS.test(intro)) lines.push("", "Tutorial: follow along on screen.");
  lines.push("");
  // Running Optimize again must not repeat lines that are already there.
  if (c && !intro.includes(`Watch the full ${c} playlist`)) lines.push(`Watch the full ${c} playlist in order${episode !== null ? ` (this is episode ${episode})` : ""}.`);
  if (!/\bsubscribe\b/i.test(intro)) lines.push("Subscribe so you don't miss the next episode, and comment your questions below.");
  let text = lines.join("\n").trim();
  if (text.length < 300 && !/watch to the end/i.test(text)) text += "\n\nWatch to the end to see every step, then try it yourself.";
  return text.slice(0, 4900);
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
    const next = optimizeTitle(input.title, input.course, input.episodeNumber, input.episodeNumber === null ? taglineOf(input.description) : null);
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
  const haystack = (title + " " + description + " " + (input.course ?? "")).toLowerCase();
  const squashed = haystack.replace(/[^\p{L}\p{N}]+/gu, "");
  const relevant = input.hashtags.some((tag) => { const head = tag.toLowerCase().slice(0, Math.max(3, Math.min(tag.length, 6))); return haystack.includes(head) || squashed.includes(head); });
  if (input.hashtags.length >= 3 && !relevant && factor("hashtags") < TARGET_SCORE) {
    // The chosen tags stay; two tags that name this video's topic go first, and the list is capped at 8.
    const topical = optimizeHashtags([], title, input.course).filter((tag) => !input.hashtags.some((t) => t.toLowerCase() === tag.toLowerCase())).slice(0, 2);
    if (topical.length) {
      hashtags = [...topical, ...input.hashtags].slice(0, 8);
      changes.push("Hashtags added: " + topical.map((t) => "#" + t).join(" "));
    }
  } else if (input.hashtags.length < 3 && factor("hashtags") < TARGET_SCORE) {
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

  let after = scoreVideoPost(asScore({ title, description, hashtags, thumbnailUrl, customThumbnail, course: input.course }));
  if (input.keepThumbnail && after.overall < TARGET_SCORE && factor("thumbnail") < TARGET_SCORE) {
    thumbnailUrl = thumbnailUrlFor(origin, title, input.course, input.episodeNumber);
    customThumbnail = true;
    changes.push("Thumbnail: replaced the video frame with a 1280x720 title card");
    after = scoreVideoPost(asScore({ title, description, hashtags, thumbnailUrl, customThumbnail, course: input.course }));
  }
  if (after.overall < TARGET_SCORE) {
    // Never invent claims to win points: say which part needs a human.
    const weak = after.factors.filter((f) => f.score < TARGET_SCORE).map((f) => f.label.toLowerCase());
    changes.push(`Still ${after.overall}: edit the ${weak.join(", ")} by hand (a number, a hook, or the viewer's problem).`);
  }
  return { title, description, hashtags, thumbnailUrl, before: before.overall, after: after.overall, changes };
}
