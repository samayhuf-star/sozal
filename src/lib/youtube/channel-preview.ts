import type { ChannelVideo } from "./channel-core";

export type PreviewAspect = "9:16" | "16:9";

/** YouTube embed URL that plays inside Sozal. Video ids are restricted to the YouTube id alphabet. */
export function youtubeEmbedUrl(videoId: string): string | null {
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) return null;
  return `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0&playsinline=1`;
}

/** Shorts play in a vertical 9:16 frame; standard videos in 16:9. */
export function previewAspect(video: Pick<ChannelVideo, "isShort">): PreviewAspect {
  return video.isShort ? "9:16" : "16:9";
}

/** YouTube refuses to embed private videos in iframes; unknown visibility is tried and falls back to the links. */
export function canEmbedVideo(video: Pick<ChannelVideo, "visibility">): boolean {
  return video.visibility !== "private";
}
