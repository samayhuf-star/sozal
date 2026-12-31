/**
 * One shape for every video on the YouTube Schedule page (shared-feed episodes and Sozal's own scheduled posts),
 * with Samay's decision and edits already merged in. Pure, so it can be unit tested.
 */
import type { ScheduledItem } from "@/lib/youtube/channel";
import { applyOverrides, DEFAULT_DECISION, feedSlotKey, postSlotKey, splitCaption, toBdtLocal, type Decision } from "@/lib/youtube/approval";
import { courseVideoUrl } from "@/lib/youtube/course-videos";
import { parseTags, SHORT_MAX_SECONDS } from "@/lib/youtube/metadata-rules";
import type { EpisodeSlot } from "@/lib/youtube/episode-feed";
import type { ThumbnailAnalysis } from "@/lib/youtube/thumbnail-analysis";
import type { SimilarPerformance } from "@/lib/youtube/post-score";

export interface DecisionView {
  decision: Decision;
  titleOverride: string | null;
  descriptionOverride: string | null;
  hashtagsOverride: string | null;
  thumbnailUrlOverride: string | null;
  publishAtOverride: string | null;
  previousScheduledAt: string | null;
  decidedAt: string | null;
  optimizeLog?: OptimizeSummary | null;
  youtubeTags?: string | null;
}

/** What the last Optimize run changed (stored as JSON on the decision row). */
export interface OptimizeSummary {
  before: number;
  after: number;
  changes: string[];
  at: string;
  auto: boolean;
  /** True when the text from before Optimize was saved and can be put back. */
  canUndo?: boolean;
  /** The last action was Undo. */
  restored?: boolean;
}

export type VideoForm = "long" | "short";

export interface VideoItem {
  key: string;
  kind: "feed" | "post";
  title: string;
  course: string | null;
  episodeLabel: string | null;
  subtitle: string | null;
  description: string;
  hashtags: string[];
  /** Real YouTube tags (snippet.tags), hidden from viewers. */
  tags: string[];
  /** Vertical and up to 3 minutes. */
  isShort: boolean;
  /** Which YouTube Schedule tab the video belongs to. */
  form: VideoForm;
  durationSec: number | null;
  thumbnailUrl: string | null;
  customThumbnail: boolean;
  videoUrl: string | null;
  duration: string | null;
  publishAt: string | null;
  publishAtLocal: string;
  sourceStatus: string;
  decision: Decision;
  decidedAt: string | null;
  edited: boolean;
  brand: string | null;
  accounts: string[];
  note: string | null;
  mediaLabel: string | null;
  optimize: OptimizeSummary | null;
  /** Server-side measurements of `thumbnailUrl` (set by the page, not by the feed). */
  thumbnailAnalysis?: ThumbnailAnalysis | null;
  /** Titles of the other videos in the same course, used to catch repeated openers. */
  siblingTitles?: string[];
  /** The owner's 1-10 rating of the Sozal post behind this item (set by the page). */
  ownerRating?: number | null;
  /** Real results of similar past YouTube videos on the same channels (set by the page). */
  similarPerformance?: SimilarPerformance | null;
}

/** Fill `siblingTitles` for every item that belongs to a course. Removed videos do not count. */
export function withSiblingTitles<T extends Pick<VideoItem, "key" | "course" | "title" | "decision" | "siblingTitles">>(items: T[]): T[] {
  return items.map((item) => (item.course ? { ...item, siblingTitles: items.filter((other) => other.key !== item.key && other.course === item.course && other.decision !== "REMOVED").map((other) => other.title) } : item));
}

const tags = (value: string | null) => (value === null ? null : value.split(/\s+/).filter(Boolean));

export function feedItem(slot: EpisodeSlot, row?: DecisionView | null): VideoItem {
  const base = { title: slot.episodeName, description: "", hashtags: [] as string[], thumbnailUrl: slot.thumbnailUrl, publishAt: slot.publishAtUtc as string | null };
  const merged = applyOverrides(base, row ? { title: row.titleOverride, description: row.descriptionOverride, hashtags: tags(row.hashtagsOverride), thumbnailUrl: row.thumbnailUrlOverride, publishAt: row.publishAtOverride } : {});
  return {
    key: feedSlotKey(slot),
    kind: "feed",
    title: merged.title,
    course: slot.courseName,
    episodeLabel: slot.episodeNumber !== null ? "Episode " + slot.episodeNumber : null,
    subtitle: null,
    description: merged.description,
    hashtags: merged.hashtags,
    thumbnailUrl: merged.thumbnailUrl,
    customThumbnail: merged.customThumbnail,
    tags: parseTags(row?.youtubeTags),
    isShort: false,
    form: "long",
    durationSec: null,
    videoUrl: slot.videoUrl ?? courseVideoUrl(slot.courseName, slot.episodeNumber),
    duration: slot.duration,
    publishAt: merged.publishAt,
    publishAtLocal: toBdtLocal(merged.publishAt),
    sourceStatus: slot.status + (slot.sourceStatus ? " · video " + slot.sourceStatus.replace("_", " ") : ""),
    decision: row?.decision ?? DEFAULT_DECISION,
    decidedAt: row?.decidedAt ?? null,
    edited: merged.edited,
    brand: null,
    accounts: [],
    note: slot.proposed ? "Proposed slot from the shared schedule" : null,
    mediaLabel: null,
    optimize: row?.optimizeLog ?? null,
  };
}

export function postItem(item: ScheduledItem & { brand: string }, row?: DecisionView | null): VideoItem {
  const media = item.media.find((m) => m.contentType.startsWith("video/") || m.kind === "VIDEO") ?? item.media[0];
  const { body, hashtags } = splitCaption(item.description);
  const base = { title: item.title, description: body, hashtags, thumbnailUrl: media?.thumbnailUrl ?? null, publishAt: item.scheduledAt };
  const merged = applyOverrides(base, { thumbnailUrl: row?.thumbnailUrlOverride ?? null });
  return {
    key: postSlotKey(item.id),
    kind: "post",
    title: merged.title,
    course: null,
    episodeLabel: null,
    subtitle: item.episode && item.episode !== item.title ? item.episode : null,
    description: merged.description,
    hashtags: merged.hashtags,
    thumbnailUrl: merged.thumbnailUrl,
    customThumbnail: merged.customThumbnail,
    tags: parseTags(row?.youtubeTags),
    isShort: isShortVideo(media?.resolution, media?.durationSec),
    form: videoForm(media?.resolution, media?.durationSec),
    durationSec: media?.durationSec ?? null,
    videoUrl: media && media.contentType.startsWith("video/") ? "/api/media/file/" + media.id : null,
    duration: media?.durationSec !== null && media?.durationSec !== undefined ? formatSeconds(media.durationSec) : null,
    publishAt: item.scheduledAt,
    publishAtLocal: toBdtLocal(item.scheduledAt),
    sourceStatus: item.status === "SCHEDULED" ? "Scheduled in Sozal" : item.status === "DRAFT" ? "Draft" : item.status,
    decision: row?.decision ?? DEFAULT_DECISION,
    decidedAt: row?.decidedAt ?? null,
    edited: false,
    brand: item.brand,
    accounts: item.targets.filter((t) => t.connected).map((t) => t.account),
    note: null,
    mediaLabel: media ? media.filename + (media.resolution ? " · " + media.resolution : "") : null,
    optimize: row?.optimizeLog ?? null,
  };
}

function isShortVideo(resolution: string | null | undefined, seconds: number | null | undefined) {
  const [w, h] = (resolution ?? "").split("x").map(Number);
  return Boolean(w && h && h > w) && (seconds === null || seconds === undefined || seconds <= SHORT_MAX_SECONDS);
}

/**
 * YouTube makes a Short out of any square or vertical video up to 3 minutes. A file that has not been measured yet counts
 * as short, because Sozal's own posts are Shorts unless they are known to be longer or landscape.
 */
export function videoForm(resolution: string | null | undefined, seconds: number | null | undefined): VideoForm {
  const [w, h] = (resolution ?? "").split("x").map(Number);
  if (w && h && w > h) return "long";
  return typeof seconds === "number" && seconds > SHORT_MAX_SECONDS ? "long" : "short";
}

function formatSeconds(seconds: number) {
  const total = Math.round(seconds);
  return Math.floor(total / 60) + ":" + String(total % 60).padStart(2, "0");
}

function readLog(value: unknown): OptimizeSummary | null {
  if (!value || typeof value !== "object") return null;
  const log = value as Record<string, unknown>;
  if (typeof log.before !== "number" || typeof log.after !== "number" || !Array.isArray(log.changes)) return null;
  return { before: log.before, after: log.after, changes: log.changes.filter((c): c is string => typeof c === "string"), at: typeof log.at === "string" ? log.at : "", auto: log.auto === true, canUndo: Boolean(log.original) && log.restored !== true, restored: log.restored === true };
}

export function toDecisionView(row: { decision: Decision; titleOverride: string | null; descriptionOverride: string | null; hashtagsOverride: string | null; thumbnailUrlOverride: string | null; publishAtOverride: Date | null; previousScheduledAt: Date | null; decidedAt: Date | null; optimizeLog?: unknown; youtubeTags?: string | null }): DecisionView {
  return {
    decision: row.decision,
    titleOverride: row.titleOverride,
    descriptionOverride: row.descriptionOverride,
    hashtagsOverride: row.hashtagsOverride,
    thumbnailUrlOverride: row.thumbnailUrlOverride,
    publishAtOverride: row.publishAtOverride?.toISOString() ?? null,
    previousScheduledAt: row.previousScheduledAt?.toISOString() ?? null,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    optimizeLog: readLog(row.optimizeLog),
    youtubeTags: row.youtubeTags ?? null,
  };
}
