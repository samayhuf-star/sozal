/**
 * YouTube's own limits for titles, descriptions, tags and hashtags, and the checklist shown after Optimize.
 * Pure (no I/O), shared by the optimizer, the publisher and the schedule page, unit tested.
 */

export const YT_TITLE_MAX = 100;
export const YT_DESCRIPTION_MAX = 5000;
/** Total for all tags, counted the way YouTube counts them (a tag with a space gets quotes, plus commas between tags). */
export const YT_TAGS_MAX = 500;
export const SHORT_MAX_SECONDS = 180;

/** YouTube rejects < and > in titles, descriptions and tags. */
export function stripAngles(text: string): string {
  return text.replace(/[<>]/g, "");
}

/** A title YouTube accepts: no angle brackets, at most 100 characters, cut between words. */
export function fitTitle(title: string): string {
  const clean = stripAngles(title).replace(/\s+/g, " ").trim();
  if (clean.length <= YT_TITLE_MAX) return clean;
  const cut = clean.slice(0, YT_TITLE_MAX + 1);
  const space = cut.lastIndexOf(" ");
  return (space > 60 ? cut.slice(0, space) : clean.slice(0, YT_TITLE_MAX)).replace(/[\s,:;–—-]+$/, "");
}

const tagCost = (tag: string) => tag.length + (tag.includes(" ") ? 2 : 0);

/** Clean, unique tags in order, stopping at YouTube's 500 character total. */
export function fitTags(tags: string[], max = 15): string[] {
  const out: string[] = [];
  let used = 0;
  for (const raw of tags) {
    const tag = stripAngles(raw).replace(/[#,"]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
    if (tag.length < 2 || tag.length > 60 || out.includes(tag)) continue;
    const cost = tagCost(tag) + (out.length ? 1 : 0);
    if (used + cost > YT_TAGS_MAX) continue;
    out.push(tag);
    used += cost;
    if (out.length >= max) break;
  }
  return out;
}

export const parseTags = (value: string | null | undefined): string[] => (value ? fitTags(value.split(","), 60) : []);

const STOP = new Set(["the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "your", "you", "is", "are", "how", "why", "what", "my", "this", "that", "it", "at", "by", "from", "via", "vs", "into", "about", "who", "when", "does", "do", "can"]);
const wordsOf = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
export const topicWords = (text: string) => [...new Set(wordsOf(text).filter((word) => word.length >= 3 && !STOP.has(word) && !/^\d+$/.test(word)))];

/** The searches to look up for a video: its title without punctuation, its first topic words and its course. */
export function searchSeeds(title: string, course: string | null): string[] {
  const topic = topicWords(title);
  const lead = title.split(/[:|?!–—(]/)[0].trim();
  return [...new Set([lead, topic.slice(0, 3).join(" "), (course ?? "").replace(/-/g, " ").replace(/\b(starter|course|basics)\b/gi, "").trim()].map((seed) => seed.toLowerCase().replace(/\s+/g, " ").trim()).filter((seed) => seed.length >= 4))].slice(0, 3);
}

/** Keep only the searches that are about this video: most of their topic words must appear in its title, course or text. */
export function relatedSearches(suggestions: string[], context: string): string[] {
  const known = new Set(topicWords(context));
  return suggestions.filter((suggestion) => {
    const topic = topicWords(suggestion);
    if (topic.length === 0) return false;
    const hits = topic.filter((word) => known.has(word) || known.has(word.replace(/s$/, "")) || known.has(word + "s")).length;
    return hits >= 1 && hits / topic.length >= (hits >= 3 ? 0.6 : 0.75);
  });
}

const URL_PATTERN = /https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]/g;
export const linksIn = (text: string) => [...new Set(text.match(URL_PATTERN) ?? [])];

/** A rewrite must never lose a link: any line of the old text whose link is missing is added back. */
export function keepLinks(next: string, previous: string): string {
  const have = new Set(linksIn(next));
  const missing = previous.split(/\r?\n/).map((line) => line.trim()).filter((line) => linksIn(line).some((link) => !have.has(link)));
  return missing.length ? next.trim() + "\n\n" + [...new Set(missing)].join("\n") : next.trim();
}

/** Numbers in `text` that appear nowhere in `source`: a sign that a claim was made up. */
export function inventedNumbers(text: string, source: string): string[] {
  const known = new Set(source.match(/\d+(?:[.,]\d+)*/g) ?? []);
  return [...new Set(text.match(/\d+(?:[.,]\d+)*/g) ?? [])].filter((value) => !known.has(value));
}

/** Three to five words for the cover image, taken from the title. */
export function coverWords(title: string): string {
  const lead = title.split(/[:|–—(]/).map((part) => part.trim()).filter((part) => part.length >= 6)[0] ?? title;
  const words = lead.replace(/[.,;!]+$/g, "").split(/\s+/);
  if (words.length <= 6) return words.join(" ");
  const strong = words.filter((word) => !STOP.has(word.toLowerCase().replace(/[^\p{L}]/gu, "")));
  return (strong.length >= 3 ? strong : words).slice(0, 5).join(" ");
}

export interface CheckInput {
  title: string;
  description: string;
  hashtags: string[];
  tags: string[];
  thumbnailUrl: string | null;
  customThumbnail: boolean;
  isShort: boolean;
  durationSec?: number | null;
}

export interface CheckItem {
  label: string;
  ok: boolean;
  detail: string;
}

/** The points that matter for a YouTube upload, each with a pass or what to fix. */
export function youtubeChecklist(input: CheckInput): CheckItem[] {
  const title = input.title.trim();
  const topic = topicWords(title);
  const opening = input.description.trim().slice(0, 150).toLowerCase();
  const hit = topic.some((word) => opening.includes(word));
  const words = input.description.trim() ? input.description.trim().split(/\s+/).length : 0;
  const minWords = input.isShort ? 20 : 60;
  const list: CheckItem[] = [
    { label: "Title", ok: title.length >= 20 && title.length <= 70, detail: title.length > YT_TITLE_MAX ? title.length + " characters: YouTube allows 100" : title.length > 70 ? title.length + " characters: the end is cut off on phones" : title.length < 20 ? title.length + " characters: too short to say what the video is about" : title.length + " characters, shows in full on phones" },
    { label: "Description", ok: words >= minWords, detail: words + " words" + (words >= minWords ? "" : ", aim for at least " + minWords) },
    { label: "Topic in the first lines", ok: hit, detail: hit ? "The opening mentions the topic of the title" : "Name the topic in the first 150 characters: that part shows in search" },
    { label: "Hashtags", ok: input.hashtags.length >= 1 && input.hashtags.length <= 15, detail: input.hashtags.length === 0 ? "None yet: use 3 to 5" : input.hashtags.length > 60 ? input.hashtags.length + ": YouTube ignores all of them above 60" : input.hashtags.length + " in the description" },
    { label: "Tags", ok: input.tags.length >= 3, detail: input.tags.length ? input.tags.length + " related tags" : "None yet: press Optimize" },
    { label: "Thumbnail", ok: input.customThumbnail, detail: input.customThumbnail ? "A designed " + (input.isShort ? "9:16 cover" : "16:9 thumbnail") + " is set" : "Not set: YouTube would pick a random frame" },
  ];
  if (input.isShort && input.durationSec) list.push({ label: "Shorts length", ok: input.durationSec <= SHORT_MAX_SECONDS, detail: Math.round(input.durationSec) + " seconds" + (input.durationSec <= SHORT_MAX_SECONDS ? "" : ": over 3 minutes it is not a Short") });
  return list;
}
