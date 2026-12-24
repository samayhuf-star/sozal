/**
 * Video Post Score: six deterministic sub-scores (0-100 each) and their exact arithmetic average, rounded to the
 * nearest whole number. No randomness and no network: only the text and thumbnail the video is going out with.
 */

export interface ScoreInput {
  title: string;
  description: string;
  hashtags: string[];
  thumbnailUrl: string | null;
  /** True when a person set the thumbnail URL (not a frame Sozal generated). */
  customThumbnail?: boolean;
  /** Course or series name, when the video belongs to one. */
  course?: string | null;
}

export interface ScoreFactor {
  key: "thumbnail" | "description" | "title" | "hashtags" | "topic" | "audience";
  label: string;
  score: number;
  reason: string;
}

export interface VideoScore {
  overall: number;
  factors: ScoreFactor[];
}

const clamp = (value: number) => Math.max(0, Math.min(100, Math.round(value)));
const PLACEHOLDER_TITLE = /^(untitled.*|video|episode\s*\d*|part\s*\d+|lesson\s*\d+|.*\(title pending\).*|)$/i;
const STOP = new Set(["the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "your", "you", "is", "are", "how", "why", "what", "my", "this", "that", "it", "at", "by", "from"]);
const HOOK = /[:?!—–-]|\b(how|why|what|secret|mistake|mistakes|fix|fixes|guide|step|steps|blueprint|checklist|formula|stop|avoid|never|best|proven|simple)\b/i;
const INTENT = /\b(how to|guide|tutorial|checklist|setup|set up|tips|mistakes|vs|step|steps|blueprint|framework|roadmap|system|formula|fixes|audit|workflow|strategy|template|stack|explained)\b/i;
const PROBLEM = /\b(stop|avoid|fix|fixes|mistake|mistakes|fail|fails|spam|struggle|why|without|never|waste|lose|losing|stuck|tired|problem|boring|slow)\b/i;
const OUTCOME = /\b(learn|get|book|rank|grow|build|double|win|save|launch|earn|master|boost|land|automate|ship|optimi[sz]e|create|scale|start)\b/i;
const SECOND = /\b(you|your|you'll|you're)\b/i;
const NUMBERED = /\d/;
const LEARN = /\b(learn|you'll|you will|how to|step|steps|tip|tips|checklist|takeaway|takeaways|discover|inside)\b/i;
const CTA = /(https?:\/\/|\b(subscribe|watch|follow|comment|download|link|join|grab|sign up)\b)/i;

export function isPlaceholderTitle(title: string): boolean {
  return PLACEHOLDER_TITLE.test(title.trim());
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

/** The exact average of the sub-scores, rounded to the nearest integer. */
export function averageScore(scores: number[]): number {
  if (scores.length === 0) return 0;
  return clamp(scores.reduce((total, value) => total + value, 0) / scores.length);
}

function words(text: string) {
  return text.toLowerCase().split(/[^\p{L}\p{N}']+/u).filter(Boolean);
}

function scoreThumbnail(input: ScoreInput): ScoreFactor {
  const url = (input.thumbnailUrl ?? "").trim();
  if (!url) return { key: "thumbnail", label: "Thumbnail", score: 0, reason: "No thumbnail yet. Add a thumbnail image URL." };
  let score = 60;
  const notes = ["has a thumbnail"];
  if (/\.(jpe?g|png|webp)(\?|$)/i.test(url) || /schedule-thumb|\/thumb/i.test(url)) {
    score += 20;
    notes.push("image file");
  }
  if (input.customThumbnail && /^https:\/\//i.test(url)) {
    score += 20;
    notes.push("custom https image");
  }
  const tip = score < 100 ? " Tip: a custom 1280x720 https image scores highest." : "";
  return { key: "thumbnail", label: "Thumbnail", score: clamp(score), reason: notes.join(", ") + "." + tip };
}

export function scoreTitle(input: ScoreInput): ScoreFactor {
  const title = input.title.trim();
  if (isPlaceholderTitle(title)) return { key: "title", label: "Title", score: 0, reason: "Placeholder title. Write the real title." };
  const length = title.length;
  const lengthPts = length >= 40 && length <= 70 ? 40 : (length >= 25 && length < 40) || (length > 70 && length <= 90) ? 28 : (length >= 10 && length < 25) || (length > 90 && length <= 100) ? 15 : 5;
  const hookPts = HOOK.test(title) ? 20 : 0;
  const specificPts = NUMBERED.test(title) ? 20 : 0;
  const count = words(title).length;
  const clarityPts = count >= 4 && count <= 14 ? 20 : 8;
  const tips: string[] = [];
  if (lengthPts < 40) tips.push("aim for 40-70 characters (now " + length + ")");
  if (!hookPts) tips.push("add a hook (how/why/a colon)");
  if (!specificPts) tips.push("add a number");
  if (clarityPts < 20) tips.push("use 4-14 words");
  return { key: "title", label: "Title", score: clamp(lengthPts + hookPts + specificPts + clarityPts), reason: tips.length ? "Tip: " + tips.join("; ") + "." : "Good length, hook, number and clarity." };
}

function scoreDescription(input: ScoreInput): ScoreFactor {
  const text = input.description.trim();
  if (!text) return { key: "description", label: "Description", score: 0, reason: "No description yet. Write what the video covers." };
  const lengthPts = text.length >= 300 ? 35 : text.length >= 150 ? 28 : text.length >= 60 ? 18 : 8;
  const firstLine = text.split(/\r?\n/).find((line) => line.trim()) ?? "";
  const hookPts = firstLine.trim().length >= 20 ? 15 : 0;
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  const structurePts = lines.length >= 3 || /^\s*([-•*]|\d+[.)])\s/m.test(text) ? 20 : 0;
  const learnPts = LEARN.test(text) ? 15 : 0;
  const ctaPts = CTA.test(text) ? 15 : 0;
  const tips: string[] = [];
  if (lengthPts < 35) tips.push("write 300+ characters (now " + text.length + ")");
  if (!hookPts) tips.push("open with a 20+ character hook line");
  if (!structurePts) tips.push("use 3+ lines or bullets");
  if (!learnPts) tips.push("state what viewers will learn");
  if (!ctaPts) tips.push("add a call to action or link");
  return { key: "description", label: "Description", score: clamp(lengthPts + hookPts + structurePts + learnPts + ctaPts), reason: tips.length ? "Tip: " + tips.join("; ") + "." : "Long, structured, with a hook, takeaways and a call to action." };
}

function scoreHashtags(input: ScoreInput): ScoreFactor {
  const tags = input.hashtags.map((tag) => normalizeTag(tag)).filter((tag): tag is string => Boolean(tag));
  if (tags.length === 0) return { key: "hashtags", label: "Hashtags", score: 0, reason: "No hashtags yet. Add 3-8 relevant tags." };
  const countPts = tags.length >= 3 && tags.length <= 8 ? 60 : tags.length <= 2 ? 30 : tags.length <= 12 ? 40 : 10;
  const unique = new Set(tags.map((tag) => tag.toLowerCase())).size === tags.length;
  const sizedOk = tags.every((tag) => tag.length >= 3 && tag.length <= 25);
  const cleanPts = unique && sizedOk ? 20 : 0;
  const haystack = (input.title + " " + input.description + " " + (input.course ?? "")).toLowerCase();
  // Tags are written without spaces (#VibeCoding), so also match against the text with spaces and dashes removed.
  const squashed = haystack.replace(/[^\p{L}\p{N}]+/gu, "");
  const relevantPts = tags.some((tag) => { const head = tag.toLowerCase().slice(0, Math.max(3, Math.min(tag.length, 6))); return haystack.includes(head) || squashed.includes(head); }) ? 20 : 0;
  const tips: string[] = [];
  if (countPts < 60) tips.push("use 3-8 tags (now " + tags.length + ")");
  if (!cleanPts) tips.push("remove duplicates and keep tags 3-25 characters");
  if (!relevantPts) tips.push("use tags that match the title or description");
  return { key: "hashtags", label: "Hashtags", score: clamp(countPts + cleanPts + relevantPts), reason: tips.length ? "Tip: " + tips.join("; ") + "." : "Good count, clean format, relevant to the video." };
}

function scoreTopic(input: ScoreInput): ScoreFactor {
  const title = input.title.trim();
  if (isPlaceholderTitle(title)) return { key: "topic", label: "Topic", score: 5, reason: "The topic is unclear until the title is written." };
  const meaningful = words(title).filter((word) => !STOP.has(word) && word.length > 2);
  const specificPts = meaningful.length >= 3 ? 30 : meaningful.length === 2 ? 15 : 5;
  const intentPts = INTENT.test(title) || INTENT.test(input.description) ? 30 : 0;
  const hasContext = Boolean((input.course ?? "").trim()) || input.hashtags.length > 0 || input.description.trim().length >= 60;
  const contextPts = hasContext ? 20 : 0;
  const genericPts = /^(video|episode|part|lesson|new video)\b/i.test(title) ? 0 : 20;
  const tips: string[] = [];
  if (specificPts < 30) tips.push("name the concrete subject (3+ key words)");
  if (!intentPts) tips.push("say the format: guide, checklist, how to, steps");
  if (!contextPts) tips.push("add a course, tags or a description");
  return { key: "topic", label: "Topic", score: clamp(specificPts + intentPts + contextPts + genericPts), reason: tips.length ? "Tip: " + tips.join("; ") + "." : "Specific, searchable topic with clear format." };
}

function scoreAudience(input: ScoreInput): ScoreFactor {
  const title = input.title.trim();
  const placeholder = isPlaceholderTitle(title);
  const text = (placeholder ? "" : title) + " " + input.description;
  if (!text.trim()) return { key: "audience", label: "Audience need to watch", score: 0, reason: "Nothing tells viewers why to watch yet." };
  const problemPts = PROBLEM.test(text) ? 25 : 0;
  const outcomePts = OUTCOME.test(text) ? 25 : 0;
  const secondPts = SECOND.test(text) ? 20 : 0;
  const specificPts = NUMBERED.test(text) ? 15 : 0;
  const supportPts = input.description.trim().length >= 100 ? 15 : 0;
  const tips: string[] = [];
  if (!problemPts) tips.push("name the viewer's problem");
  if (!outcomePts) tips.push("promise an outcome");
  if (!secondPts) tips.push("speak to \"you\"");
  if (!specificPts) tips.push("add a number or timeframe");
  if (!supportPts) tips.push("back it up in a 100+ character description");
  return { key: "audience", label: "Audience need to watch", score: clamp(problemPts + outcomePts + secondPts + specificPts + supportPts), reason: tips.length ? "Tip: " + tips.join("; ") + "." : "Clear problem, outcome and reason to watch." };
}

export function scoreVideoPost(input: ScoreInput): VideoScore {
  const factors = [scoreThumbnail(input), scoreDescription(input), scoreTitle(input), scoreHashtags(input), scoreTopic(input), scoreAudience(input)];
  return { overall: averageScore(factors.map((factor) => factor.score)), factors };
}
