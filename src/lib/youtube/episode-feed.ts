/**
 * Daily YouTube episode schedule from the shared feed https://home.esamay.live/youtube-schedule/schedule.json (schema_version 1.x).
 * Read-only. One slot per day; slots are proposed until Samay approves them.
 */
import { isAgenticAiEpisode } from "@/lib/youtube/approval";
import { arr, fetchSharedFeed, num, rec, str } from "@/lib/shared-feed";

export const FEED_URL = "https://home.esamay.live/youtube-schedule/schedule.json";
export const PAGE_URL = "https://home.esamay.live/youtube-schedule/";

export interface EpisodeSlot {
  dayIndex: number;
  episodeName: string;
  courseName: string;
  episodeNumber: number | null;
  /** "m:ss" or null when not recorded. */
  duration: string | null;
  publishAtBdt: string;
  publishAtUtc: string;
  /** YYYY-MM-DD in Asia/Dhaka. */
  publishDay: string;
  status: string;
  sourceStatus: string;
  videoUrl: string | null;
  proposed: boolean;
  thumbnailUrl: string | null;
}

export interface EpisodeFeed {
  slots: EpisodeSlot[];
  note: string;
  generatedAt: string | null;
  byStatus: Array<{ status: string; count: number }>;
  /** Agentic AI course episodes dropped from the feed (they never reach the YouTube Schedule). */
  removedAgenticAi: number;
}

export type EpisodeResult =
  | { ok: true; feed: EpisodeFeed; fetchedAt: string; stale: boolean; warning: string | null; feedUrl: string; sourceUrl: string }
  | { ok: false; error: string; fetchedAt: string; feedUrl: string; sourceUrl: string };

export function buildEpisodeFeed(raw: unknown): EpisodeFeed {
  const root = rec(raw);
  const all: EpisodeSlot[] = arr(root.slots).map((value, index) => {
    const slot = rec(value);
    const bdt = str(slot.publish_datetime_bdt);
    const utc = str(slot.publish_datetime_utc);
    const when = new Date(utc || bdt);
    const valid = !Number.isNaN(when.getTime());
    const video = str(slot.video_url);
    const thumb = str(slot.thumbnail_url);
    return {
      dayIndex: num(slot.day_index) ?? index + 1,
      episodeName: str(slot.episode_name, "Untitled episode"),
      courseName: str(slot.course_name, "—"),
      episodeNumber: num(slot.episode_number),
      duration: str(slot.duration) || null,
      publishAtBdt: bdt,
      publishAtUtc: valid ? when.toISOString() : "",
      publishDay: valid ? new Date(when.getTime() + 6 * 3600 * 1000).toISOString().slice(0, 10) : "",
      status: str(slot.status, "Queued"),
      sourceStatus: str(slot.source_status),
      videoUrl: /^https?:\/\//i.test(video) ? video : null,
      proposed: slot.proposed !== false,
      thumbnailUrl: /^https?:\/\//i.test(thumb) ? thumb : null,
    };
  }).filter((slot) => slot.publishAtUtc).sort((a, b) => a.publishAtUtc.localeCompare(b.publishAtUtc));
  const slots = all.filter((slot) => !isAgenticAiEpisode(slot));
  const counts = new Map<string, number>();
  for (const slot of slots) counts.set(slot.status, (counts.get(slot.status) ?? 0) + 1);
  return { slots, note: str(root.note), generatedAt: str(root.generated_at_utc) || null, byStatus: [...counts.entries()].map(([status, count]) => ({ status, count })), removedAgenticAi: all.length - slots.length };
}

export async function getYoutubeEpisodes(options: { refresh?: boolean } = {}): Promise<EpisodeResult> {
  const fetched = await fetchSharedFeed(FEED_URL, options);
  if (!fetched.ok) return { ok: false, error: fetched.error, fetchedAt: fetched.fetchedAt, feedUrl: FEED_URL, sourceUrl: PAGE_URL };
  return { ok: true, feed: buildEpisodeFeed(fetched.json), fetchedAt: fetched.fetchedAt, stale: fetched.stale, warning: fetched.warning, feedUrl: FEED_URL, sourceUrl: PAGE_URL };
}
