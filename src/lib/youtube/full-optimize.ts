import "server-only";

import { storeApiMedia } from "@/lib/api-media";
import { writeYoutubeMetadata } from "@/lib/youtube/ai-metadata";
import { opensBlank, pickFrames, renderCover, speechAudio, type Frame } from "@/lib/youtube/cover";
import { localFile, probeMedia } from "@/lib/youtube/media-probe";
import { coverWords, fitTags, fitTitle, searchSeeds, SHORT_MAX_SECONDS } from "@/lib/youtube/metadata-rules";
import { optimizeVideo, thumbnailUrlFor, type OptimizeInput, type OptimizeResult } from "@/lib/youtube/optimizer";
import { scoreVideoPost } from "@/lib/youtube/post-score";
import { relatedYoutubeSearches } from "@/lib/youtube/search-suggest";
import { analyseThumbnail } from "@/lib/youtube/thumbnail-fetch";
import { isGeneratedThumbUrl } from "@/lib/youtube/thumbnail-analysis";

const COMMUNITY_URL = "https://www.skool.com/build-with-samay-9654";

export interface FullOptimizeInput extends OptimizeInput {
  brand: string | null;
  workspaceId: string | null;
  media: { id: string; storageKey: string; sizeBytes: number } | null;
  bestTitles: string[];
  tags: string[];
  /** The cover an earlier Optimize run made. Only that one may be replaced; an image the owner chose is kept. */
  previousCover: string | null;
}

export interface FullOptimizeResult extends OptimizeResult {
  tags: string[];
  /** Set when this run made the cover image. */
  cover: string | null;
}

/**
 * The Optimize button: title, description, hashtags, tags and thumbnail for one video.
 * The text comes from listening to the video itself when its file is stored here. If the AI writer cannot be used,
 * the title and description are kept, everything else is still done, and the reason is shown on the card.
 */
export async function optimizeEverything(input: FullOptimizeInput, origin: string): Promise<FullOptimizeResult> {
  const advice: string[] = [];
  const changes: string[] = [];
  const file = input.media ? await localFile(input.media.storageKey) : null;
  const probe = input.media && file ? await probeMedia(input.media.id, input.media.storageKey, input.media.sizeBytes) : null;
  const [w, h] = (probe?.resolution ?? "").split("x").map(Number);
  const vertical = Boolean(w && h && h > w);
  const duration = probe?.durationSec ?? null;
  const isShort = vertical && (duration === null || duration <= SHORT_MAX_SECONDS);

  const frames: Frame[] = file && duration ? await pickFrames(file, duration).catch(() => []) : [];
  const [audio, blank, searches] = await Promise.all([
    file ? speechAudio(file).catch(() => null) : null,
    file ? opensBlank(file).catch(() => false) : false,
    relatedYoutubeSearches(input.title, input.course, input.description),
  ]);

  const ai = await writeYoutubeMetadata({ title: input.title, description: input.description, hashtags: input.hashtags, course: input.course, episode: input.episodeNumber, brand: input.brand, isShort, searches, bestTitles: input.bestTitles, audio, frames: frames.map((frame) => frame.jpeg) });
  if (!ai.ok) advice.push("Title and description were not rewritten: " + ai.reason + ".");

  const title = ai.ok ? ai.data.title : fitTitle(input.title);
  let description = ai.ok ? ai.data.description : input.description;
  if ((input.course || /samay/i.test(input.brand ?? "")) && description.trim() && !description.includes("skool.com")) description = description.trim() + "\n\nJoin the free Build With Samay community:\n" + COMMUNITY_URL;

  // Without the writer, too few hashtags are filled from real searches ("cold email spam" -> ColdEmailSpam).
  const fromSearches = searches.filter((search) => search.split(" ").length <= 3).slice(0, 3).map((search) => search.split(" ").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(""));
  // Guessed word pairs from the title ("CallBecomes") are dropped as soon as there are three real searches to use.
  const searched = searches.join(" ").replace(/ /g, "");
  const own = fromSearches.length >= 3 ? input.hashtags.filter((tag) => searched.includes(tag.toLowerCase())) : input.hashtags;
  const hashtags = ai.ok && ai.data.hashtags.length ? ai.data.hashtags : [...own, ...fromSearches].slice(0, 5);
  // Hashtag cleaning, title-card handling and scoring stay in one place: the pure optimizer.
  const base = optimizeVideo({ ...input, title, description, hashtags, keepThumbnail: true }, origin);
  const tags = fitTags([...(ai.ok ? ai.data.tags : []), ...searches, ...(ai.ok ? [] : [...input.tags, ...searchSeeds(base.title, input.course)])]);

  if (base.title !== input.title.trim()) changes.push(`Title: "${input.title.trim()}" → "${base.title}"`);
  if (base.description !== input.description.trim()) changes.push("Description: " + (!ai.ok ? "community link added" : input.description.trim() ? "rewritten" : "written") + " (" + base.description.split(/\s+/).length + " words" + (ai.ok && audio ? ", from what is said in the video" : "") + ")");
  if (base.hashtags.join(" ").toLowerCase() !== input.hashtags.join(" ").toLowerCase()) changes.push("Hashtags: " + base.hashtags.map((tag) => "#" + tag).join(" "));
  if (tags.join() !== input.tags.join()) changes.push("Tags: " + tags.join(", "));

  let thumbnailUrl = input.thumbnailUrl ?? "";
  let cover: string | null = null;
  const replaceable = !input.customThumbnail || thumbnailUrl === input.previousCover || isGeneratedThumbUrl(thumbnailUrl);
  if (!replaceable) advice.push("Your own thumbnail was kept.");
  else if (frames.length && input.workspaceId) {
    try {
      const frame = frames[(ai.ok ? ai.data.bestFrame : null) ?? 0];
      const image = await renderCover(frame.jpeg, (ai.ok && ai.data.coverText) || coverWords(base.title), vertical);
      const stored = await storeApiMedia({ workspaceId: input.workspaceId, filename: "youtube-thumbnail.jpg", contentType: "image/jpeg", body: image });
      if (!stored.ok || !stored.media.publicUrl) throw new Error(stored.ok ? "no public address" : stored.error);
      cover = thumbnailUrl = stored.media.publicUrl;
      changes.push("Thumbnail: made from a clear frame of the video (" + (vertical ? "1080x1920" : "1280x720") + ")");
    } catch (error) {
      advice.push("Thumbnail was not made: " + (error instanceof Error ? error.message.slice(0, 160) : "unknown error"));
    }
  } else if (!input.media) {
    // A course episode with no file in Sozal: a title card is the best that can be drawn.
    const card = thumbnailUrlFor(origin, base.title, input.course, input.episodeNumber);
    if (card !== thumbnailUrl) changes.push("Thumbnail: title card drawn for the new title");
    thumbnailUrl = card;
  } else advice.push("Thumbnail was not made: the video file could not be read.");
  if (blank) advice.push("The video opens on a black frame. Trim the start: viewers see that frame first.");

  const analysis = cover ? await analyseThumbnail(cover) : thumbnailUrl === input.thumbnailUrl ? input.thumbnailAnalysis : null;
  const after = scoreVideoPost({ title: base.title, description: base.description, hashtags: base.hashtags, thumbnailUrl: thumbnailUrl || null, course: input.course, thumbnailAnalysis: analysis, siblingTitles: input.siblingTitles, ownerRating: input.ownerRating, similarPerformance: input.similarPerformance });
  const before = scoreVideoPost({ title: input.title, description: input.description, hashtags: input.hashtags, thumbnailUrl: input.thumbnailUrl, course: input.course, thumbnailAnalysis: input.thumbnailAnalysis, siblingTitles: input.siblingTitles, ownerRating: input.ownerRating, similarPerformance: input.similarPerformance });
  return { title: base.title, description: base.description, hashtags: base.hashtags, tags, thumbnailUrl, cover, before: before.overall, after: after.overall, changes, advice };
}
