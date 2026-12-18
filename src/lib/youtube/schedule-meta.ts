/**
 * Pure helpers for the My Channel > Schedule tab: turn a scheduled Sozal post (course title + caption)
 * into the episode headline, description, hashtags and the linked full video. No I/O here, so it is unit-testable.
 */

export interface FullVideoLink {
  title: string | null;
  url: string;
  videoId: string | null;
}

export interface CaptionParts {
  /** First non-empty caption line: the per-video hook, used as the episode name. */
  episode: string | null;
  hashtags: string[];
  fullVideo: FullVideoLink | null;
}

const HASHTAG = /#[\p{L}\p{N}_]+/gu;
const YT_URL = /https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([\w-]{11})[^\s]*/i;

/** Split a caption into episode headline, hashtags and the "Watch the full video" link, when present. */
export function parseCaption(caption: string): CaptionParts {
  const lines = caption.split(/\r?\n/).map((line) => line.trim());
  const first = lines.find((line) => line.length > 0 && !/^(#[\p{L}\p{N}_]+\s*)+$/u.test(line)) ?? null;
  const hashtags = [...new Set((caption.match(HASHTAG) ?? []).map((tag) => tag.slice(1)))];
  let fullVideo: FullVideoLink | null = null;
  for (const line of lines) {
    const match = YT_URL.exec(line);
    if (!match) continue;
    const before = line.slice(0, match.index).replace(/^watch the full video\s*:?\s*/i, "").trim();
    fullVideo = { title: before || null, url: match[0], videoId: match[1] ?? null };
    break;
  }
  return { episode: first, hashtags, fullVideo };
}

/** Seconds from ffmpeg stderr ("Duration: HH:MM:SS.cc"), or null. */
export function parseFfmpegDuration(stderr: string): number | null {
  const match = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(stderr);
  if (!match) return null;
  const seconds = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 10) / 10 : null;
}

/** "1080x1920" from ffmpeg stderr video stream line, or null. */
export function parseFfmpegResolution(stderr: string): string | null {
  const match = /Video:.*?\b(\d{2,5})x(\d{2,5})\b/.exec(stderr);
  return match ? `${match[1]}x${match[2]}` : null;
}

/** "0:20" / "1:02:03" */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "—";
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}
