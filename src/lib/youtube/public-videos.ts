/** Parsers for a public (not signed-in) YouTube channel: video/Shorts listing pages and the channel RSS feed. Pure, unit tested. */

import { extractInitialData, parseCount, type ChannelVideo } from "@/lib/youtube/channel-core";
import type { PublicVideoItem } from "@/lib/youtube/channel-keys";

const VIDEO_ID = /^[\w-]{11}$/;

const CHANNEL_ID_IN_HTML = [/"externalId":"(UC[\w-]{22})"/, /<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/, /"channelId":"(UC[\w-]{22})"/];

/** The UC… id a YouTube channel page belongs to. */
export function channelIdInPage(html: string): string | null {
  for (const pattern of CHANNEL_ID_IN_HTML) {
    const match = pattern.exec(html);
    if (match) return match[1];
  }
  return null;
}

/** The video id in a youtube.com or youtu.be link. */
export function videoIdInUrl(url: string | null | undefined): string | null {
  return /(?:[?&]v=|youtu\.be\/|\/(?:shorts|live|embed)\/)([\w-]{11})(?![\w-])/.exec(url ?? "")?.[1] ?? null;
}

function walk(node: unknown, visit: (key: string, value: Record<string, unknown>) => void, depth = 0) {
  if (depth > 40 || !node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) walk(item, visit, depth + 1);
    return;
  }
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (value && typeof value === "object" && !Array.isArray(value)) visit(key, value as Record<string, unknown>);
    walk(value, visit, depth + 1);
  }
}

function strings(node: unknown, out: string[] = [], depth = 0): string[] {
  if (depth > 10 || out.length > 120) return out;
  if (typeof node === "string") out.push(node);
  else if (Array.isArray(node)) node.forEach((item) => strings(item, out, depth + 1));
  else if (node && typeof node === "object") Object.values(node).forEach((item) => strings(item, out, depth + 1));
  return out;
}

function text(node: unknown): string | null {
  if (typeof node === "string") return node;
  if (!node || typeof node !== "object") return null;
  const n = node as Record<string, unknown>;
  if (typeof n.simpleText === "string") return n.simpleText;
  if (typeof n.content === "string") return n.content;
  if (Array.isArray(n.runs)) return n.runs.map((run) => (run && typeof run === "object" && typeof (run as { text?: unknown }).text === "string" ? (run as { text: string }).text : "")).join("") || null;
  return null;
}

const VIEWS = /^([\d.,]+\s*[KMB]?)\s+views?$/i;
const AGO = /\b(\d+\s+(?:second|minute|hour|day|week|month|year)s?\s+ago|Streamed.*|Premiered.*)$/i;

function viewsFrom(parts: string[]): number | null {
  for (const part of parts) {
    const match = VIEWS.exec(part.trim());
    if (match) return parseCount(match[1]);
    if (/^no views$/i.test(part.trim())) return 0;
  }
  return null;
}

/** Videos from a public /videos or /shorts page (ytInitialData): videoRenderer, lockupViewModel and shortsLockupViewModel. */
export function parsePublicVideoPage(html: string, shortsPage: boolean): PublicVideoItem[] {
  const data = extractInitialData(html);
  if (!data) return [];
  const found = new Map<string, PublicVideoItem>();
  const add = (item: PublicVideoItem) => {
    if (VIDEO_ID.test(item.id) && !found.has(item.id)) found.set(item.id, item);
  };
  walk(data, (key, value) => {
    if (key === "videoRenderer" && typeof value.videoId === "string") {
      const parts = [text(value.viewCountText), text(value.publishedTimeText)].filter((part): part is string => Boolean(part));
      add({
        id: value.videoId,
        title: text(value.title) ?? "Untitled",
        views: viewsFrom(parts),
        isShort: shortsPage,
        durationText: text(value.lengthText),
        postedText: text(value.publishedTimeText),
      });
    } else if (key === "lockupViewModel" && typeof value.contentId === "string") {
      const metadata = (value.metadata as { lockupMetadataViewModel?: Record<string, unknown> } | undefined)?.lockupMetadataViewModel ?? {};
      const parts = strings(metadata.metadata).map((part) => part.trim()).filter(Boolean);
      const badge = strings(value.contentImage).find((part) => /^\d{1,2}(:\d{2}){1,2}$/.test(part)) ?? null;
      add({
        id: value.contentId,
        title: text(metadata.title) ?? "Untitled",
        views: viewsFrom(parts),
        isShort: shortsPage,
        durationText: badge,
        postedText: parts.find((part) => AGO.test(part)) ?? null,
      });
    } else if (key === "shortsLockupViewModel") {
      const endpoint = (value.onTap as { innertubeCommand?: { reelWatchEndpoint?: { videoId?: string } } } | undefined)?.innertubeCommand?.reelWatchEndpoint;
      const id = endpoint?.videoId;
      if (typeof id !== "string") return;
      const overlay = (value.overlayMetadata ?? {}) as { primaryText?: unknown; secondaryText?: unknown };
      let title = text(overlay.primaryText);
      let views = viewsFrom([text(overlay.secondaryText) ?? ""]);
      const accessibility = typeof value.accessibilityText === "string" ? value.accessibilityText : "";
      const parsed = /^(.*), ([\d.,]+\s*[KMB]?|No) views? - play Short$/i.exec(accessibility);
      if (parsed) {
        title = title ?? parsed[1];
        if (views === null) views = /^no$/i.test(parsed[2]) ? 0 : parseCount(parsed[2]);
      }
      add({ id, title: title ?? "Short", views, isShort: true, durationText: null, postedText: null });
    }
  });
  return [...found.values()];
}

export interface RssEntry {
  id: string;
  title: string;
  publishedAt: string | null;
  views: number | null;
}

function decodeXml(value: string) {
  return value.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");
}

/** Entries of a channel RSS feed (latest 15 videos, with exact view counts and publish dates). */
export function parseRssEntries(xml: string): RssEntry[] {
  const entries: RssEntry[] = [];
  const pattern = /<entry>([\s\S]*?)<\/entry>/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(xml))) {
    const body = match[1];
    const id = /<yt:videoId>([\w-]{11})<\/yt:videoId>/.exec(body)?.[1];
    if (!id) continue;
    const title = /<title>([\s\S]*?)<\/title>/.exec(body)?.[1];
    const published = /<published>([^<]+)<\/published>/.exec(body)?.[1] ?? null;
    const views = /<media:statistics views="(\d+)"/.exec(body)?.[1];
    entries.push({ id, title: title ? decodeXml(title.trim()) : "Untitled", publishedAt: published && !Number.isNaN(Date.parse(published)) ? new Date(published).toISOString() : null, views: views ? Number(views) : null });
  }
  return entries;
}

/** Combine the listing pages and RSS into ChannelVideo rows. Fields YouTube only shares with the owner (likes, comments, retention) stay 0. */
export function buildPublicVideos(input: { videos: PublicVideoItem[]; shorts: PublicVideoItem[]; rss: RssEntry[] }): ChannelVideo[] {
  const rss = new Map(input.rss.map((entry) => [entry.id, entry]));
  const shortIds = new Set(input.shorts.map((item) => item.id));
  const merged = new Map<string, PublicVideoItem>();
  for (const item of [...input.videos, ...input.shorts]) {
    const previous = merged.get(item.id);
    merged.set(item.id, previous ? { ...previous, ...Object.fromEntries(Object.entries(item).filter(([, value]) => value !== null)) } as PublicVideoItem : item);
  }
  for (const entry of input.rss) {
    if (!merged.has(entry.id)) merged.set(entry.id, { id: entry.id, title: entry.title, views: entry.views, isShort: false, durationText: null, postedText: null });
  }
  return [...merged.values()].map((item) => {
    const feed = rss.get(item.id);
    const isShort = shortIds.has(item.id);
    return {
      id: item.id,
      title: item.title || feed?.title || "Untitled",
      caption: "",
      thumbnail: `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
      url: isShort ? `https://www.youtube.com/shorts/${item.id}` : `https://www.youtube.com/watch?v=${item.id}`,
      // Studio needs the owner's Google sign-in: public channels have no Studio link.
      studioUrl: "",
      postedAt: feed?.publishedAt ?? null,
      views: feed?.views ?? item.views ?? 0,
      likes: 0,
      comments: 0,
      shares: 0,
      estimatedMinutesWatched: 0,
      averageViewDuration: 0,
      averageViewPercentage: 0,
      subscribersGained: 0,
      subscribersLost: 0,
      videosAddedToPlaylists: 0,
      isShort,
      visibility: "public" as const,
    };
  });
}
