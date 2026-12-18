/** Long-form vs Shorts filtering for the Clips video grid (pure, unit tested). */

export type ClipSourceVideo = {
  id: string;
  title: string;
  caption: string;
  url: string;
  thumbnail: string;
  postedAt: string | null;
  views: number;
  isShort: boolean;
};

export type VideoSort = "newest" | "oldest" | "views";

export function isShortVideo(video: Pick<ClipSourceVideo, "isShort" | "url" | "title" | "caption">) {
  return video.isShort || /\/shorts\//i.test(video.url) || /#shorts\b/i.test(`${video.title} ${video.caption}`);
}

export function filterVideos<T extends ClipSourceVideo>(videos: T[], options: { showAll?: boolean; query?: string; sort?: VideoSort } = {}): T[] {
  const query = (options.query ?? "").trim().toLowerCase();
  const time = (v: T) => (v.postedAt ? Date.parse(v.postedAt) || 0 : 0);
  const list = videos.filter((v) => (options.showAll || !isShortVideo(v)) && (!query || v.title.toLowerCase().includes(query)));
  const sort = options.sort ?? "newest";
  return list.sort((a, b) => (sort === "views" ? b.views - a.views : sort === "oldest" ? time(a) - time(b) : time(b) - time(a)));
}
