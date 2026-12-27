/** Pure rules for sharing new long YouTube videos as link posts (unit tested; no database, no network). */
import type { SocialPlatform } from "@prisma/client";

import type { RssEntry } from "@/lib/youtube/public-videos";

/** Networks where a picture plus a link works. Instagram is left out: links in its captions can't be tapped. */
export const SHARE_PLATFORMS: SocialPlatform[] = ["FACEBOOK", "X", "LINKEDIN", "PINTEREST", "THREADS"];

/** The first shares wait for Approve; once this many were approved, later ones go out by themselves. */
export const APPROVED_BEFORE_AUTO = 3;

/** Feed entries that appeared after sharing was switched on and were not looked at yet, oldest first. */
export function newVideos(entries: RssEntry[], since: Date, seen: ReadonlySet<string>): RssEntry[] {
  return entries
    .filter((entry) => entry.publishedAt && Date.parse(entry.publishedAt) > since.getTime() && !seen.has(entry.id) && !/#shorts?\b/i.test(entry.title))
    .sort((a, b) => Date.parse(a.publishedAt!) - Date.parse(b.publishedAt!));
}

export function shareCaption(input: { title: string; videoId: string; site: string | null; hashtags: string[] }) {
  const link = `https://www.youtube.com/watch?v=${input.videoId}`;
  const tags = input.hashtags.slice(0, 5).map((tag) => `#${tag.replace(/^#+/, "")}`).join(" ");
  const caption = [`New video: ${input.title}`, `Watch it here: ${link}`, input.site ? `More free tools and courses: ${input.site}` : "", tags].filter(Boolean).join("\n\n");
  // X counts every link as 23 characters, so this always fits and keeps the link.
  const short = `New video: ${input.title.length > 200 ? `${input.title.slice(0, 199)}…` : input.title}\n\n${link}`;
  return { caption, short };
}
