/** Short or long, and how long: shared by My Channels and the YouTube Schedule (pure, unit tested). */
import { SHORT_MAX_SECONDS } from "@/lib/youtube/metadata-rules";

export type VideoForm = "long" | "short";

/**
 * YouTube makes a Short out of any square or vertical video up to 3 minutes. A file that has not been measured yet counts
 * as short, because Sozal's own posts are Shorts unless they are known to be longer or landscape.
 */
export function videoForm(resolution: string | null | undefined, seconds: number | null | undefined): VideoForm {
  const [w, h] = (resolution ?? "").split("x").map(Number);
  if (w && h && w > h) return "long";
  return typeof seconds === "number" && seconds > SHORT_MAX_SECONDS ? "long" : "short";
}

/** 18 -> "0:18", 3725 -> "1:02:05". Null when the length is not known. */
export function formatDuration(seconds: number | null | undefined): string | null {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.max(1, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? h + ":" + String(m).padStart(2, "0") + ":" + s : m + ":" + s;
}

/** YouTube API lengths: "PT1H2M5S" -> 3725. Live or unprocessed videos ("P0D") have no length. */
export function parseIsoDuration(value: string | null | undefined): number | null {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value ?? "");
  if (!match) return null;
  const [d, h, m, s] = match.slice(1).map((part) => Number(part ?? 0));
  return d * 86400 + h * 3600 + m * 60 + s || null;
}

/** Length written in a public watch page. */
export function watchHtmlSeconds(html: string): number | null {
  const match = /"lengthSeconds":"(\d+)"/.exec(html);
  return match ? Number(match[1]) || null : null;
}

/** The tag shown on a video. "Video" is a regular video that is 3 minutes or less, so it is not called long. */
export function formTag(video: { isShort: boolean; durationSec: number | null; formKnown: boolean }): "Short" | "Long" | "Video" | null {
  if (video.isShort) return "Short";
  if (video.durationSec !== null && video.durationSec > SHORT_MAX_SECONDS) return "Long";
  return video.formKnown ? (video.durationSec === null ? "Long" : "Video") : null;
}
