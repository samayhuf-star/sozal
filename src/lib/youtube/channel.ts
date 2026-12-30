import "server-only";

import { readFile, writeFile } from "node:fs/promises";

import { prisma } from "@/lib/db";
import { probeMedia } from "@/lib/youtube/media-probe";
import { env } from "@/lib/env";
import { liveAdapter, readFeedRows } from "@/lib/postforme/live";
import { loadSettings } from "@/lib/settings";
import {
  normalizeFeedRows,
  parseChannelAbout,
  parsePlaylists,
  parseRssViews,
  parseVideoIds,
  pickYoutubeWorkspaceId,
  summarizeVideos,
  watchHtmlUnlisted,
  type ChannelPlaylist,
  type ChannelVideo,
  type PublicChannelInfo,
  type Visibility,
} from "@/lib/youtube/channel-core";
import { isSameChannel } from "@/lib/youtube/channel-keys";
import { buildPublicVideos, channelIdInPage, parsePublicVideoPage, parseRssEntries, videoIdInUrl } from "@/lib/youtube/public-videos";
import { parseCaption } from "@/lib/youtube/schedule-meta";

export const PAYLOAD_TTL_MS = 15 * 60 * 1000;
const VISIBILITY_TTL_MS = 6 * 60 * 60 * 1000;
const OEMBED_TIMEOUT_MS = 3500;
const WATCH_TIMEOUT_MS = 4000;
export const RSS_TIMEOUT_MS = 4000;
export const PAGE_TIMEOUT_MS = 6000;
const VISIBILITY_BUDGET_MS = 40_000;

export interface ScheduledMedia {
  id: string;
  kind: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  status: string;
  url: string | null;
  durationSec: number | null;
  resolution: string | null;
  /** Preview frame generated from the stored video file (null when there is no video). */
  thumbnailUrl: string | null;
}

export interface ScheduledItem {
  id: string;
  /** Post title as stored (for course promos this is the course name). */
  title: string;
  /** First line of the YouTube caption: the per-video hook / episode name. */
  episode: string | null;
  /** Short caption preview (kept for backwards compatibility). */
  caption: string;
  /** Full caption that will be sent to YouTube (the YouTube caption override when set, else the post caption). */
  description: string;
  hashtags: string[];
  fullVideo: { title: string | null; url: string; videoId: string | null } | null;
  status: string;
  scheduledAt: string | null;
  timezone: string;
  createdAt: string;
  media: ScheduledMedia[];
  targets: Array<{ account: string; accountId: string; status: string; connected: boolean }>;
  /** Visibility Sozal sends to YouTube on publish (platform_configurations.youtube.privacy_status). */
  publishVisibility: string;
  /** Earlier scheduled posts that use the same caption text and/or the same video file. */
  repeats: Array<{ id: string; scheduledAt: string | null; sameCaption: boolean; sameMedia: boolean }>;
}

export interface ChannelPayload {
  connected: true;
  /** `acct:<SocialAccount.id>` (connected with Google) or `pub:<YoutubePublicChannel.id>` (added by handle/link). */
  key: string;
  kind: "oauth" | "public";
  workspaceId: string;
  account: { id: string; displayName: string; username: string; health: string };
  channelId: string | null;
  channel: PublicChannelInfo;
  channelUrl: string;
  studioUrl: string;
  kpis: ReturnType<typeof summarizeVideos> & {
    visibility: { public: number; unlisted: number; private: number; unknown: number };
    playlistCount: number;
    playlistViews: number;
  };
  videos: ChannelVideo[];
  /** "feed": every video, from Post for Me. "public": only what YouTube lists publicly (latest videos and Shorts). */
  videosFrom: "feed" | "public";
  playlists: ChannelPlaylist[];
  feedComplete: boolean;
  schedule: { upcoming: ScheduledItem[]; undatedDrafts: ScheduledItem[]; hasNativeOAuth: false; hasYouTubeApiKey: boolean };
  syncedAt: string;
}

export type ChannelResult = { connected: false } | ChannelPayload;

const payloadCache = new Map<string, { at: number; value: ChannelPayload }>();
const inflight = new Map<string, Promise<ChannelPayload>>();

// ---------- low-level YouTube fetching (never hangs) ----------

export async function ytFetch(url: string, timeoutMs: number): Promise<{ status: number; text: string } | null> {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
      headers: {
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9",
        Cookie: "CONSENT=YES+1; SOCS=CAI",
      },
    });
    return { status: response.status, text: await response.text() };
  } catch {
    return null;
  }
}

export async function mapLimit<T, R>(items: T[], limit: number, deadline: number, fn: (item: T) => Promise<R>): Promise<Array<R | undefined>> {
  const results: Array<R | undefined> = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length && Date.now() < deadline) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export async function youtubeApiKey() {
  await loadSettings();
  return env("YOUTUBE_API_KEY") ?? null;
}

// ---------- public channel info ----------

export async function publicChannelInfo(base: string, channelId: string | null, apiKey: string | null): Promise<PublicChannelInfo> {
  if (apiKey && channelId) {
    const response = await ytFetch(`https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&id=${encodeURIComponent(channelId)}&key=${encodeURIComponent(apiKey)}`, PAGE_TIMEOUT_MS);
    if (response?.status === 200) {
      try {
        const item = (JSON.parse(response.text) as { items?: Array<{ snippet?: { title?: string; customUrl?: string; thumbnails?: Record<string, { url?: string }> }; statistics?: Record<string, unknown> }> }).items?.[0];
        if (item) {
          const stats = item.statistics ?? {};
          const toNum = (v: unknown) => (typeof v === "string" && /^\d+$/.test(v) ? Number(v) : null);
          const subs = stats.hiddenSubscriberCount === true ? null : toNum(stats.subscriberCount);
          return {
            channelName: item.snippet?.title ?? null,
            handle: item.snippet?.customUrl ?? null,
            subscribers: subs,
            subscribersText: subs === null ? null : `${subs.toLocaleString("en-US")} subscribers`,
            publicViews: toNum(stats.viewCount),
            publicViewsText: toNum(stats.viewCount) === null ? null : `${toNum(stats.viewCount)!.toLocaleString("en-US")} views`,
            publicVideoCount: toNum(stats.videoCount),
            publicVideoCountText: toNum(stats.videoCount) === null ? null : `${toNum(stats.videoCount)!.toLocaleString("en-US")} videos`,
            avatarUrl: item.snippet?.thumbnails?.high?.url ?? item.snippet?.thumbnails?.default?.url ?? null,
          };
        }
      } catch {
        // fall through to scraping
      }
    }
  }
  const page = await ytFetch(`${base}/about`, PAGE_TIMEOUT_MS);
  if (page?.status === 200) return parseChannelAbout(page.text);
  return { channelName: null, handle: null, subscribers: null, subscribersText: null, publicViews: null, publicViewsText: null, publicVideoCount: null, publicVideoCountText: null, avatarUrl: null };
}

/** What anyone can see on the channel's YouTube pages: the latest videos and Shorts, with views. */
export async function publicListing(base: string, channelId: string | null) {
  const [shorts, videos, rss] = await Promise.all([
    ytFetch(`${base}/shorts`, PAGE_TIMEOUT_MS),
    ytFetch(`${base}/videos`, PAGE_TIMEOUT_MS),
    channelId ? ytFetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`, RSS_TIMEOUT_MS) : Promise.resolve(null),
  ]);
  return {
    videos: buildPublicVideos({
      videos: videos?.status === 200 ? parsePublicVideoPage(videos.text, false) : [],
      shorts: shorts?.status === 200 ? parsePublicVideoPage(shorts.text, true) : [],
      rss: rss?.status === 200 ? parseRssEntries(rss.text) : [],
    }),
    shortIds: new Set(shorts?.status === 200 ? parseVideoIds(shorts.text) : []),
    listedIds: new Set([
      ...(shorts?.status === 200 ? parseVideoIds(shorts.text) : []),
      ...(videos?.status === 200 ? parseVideoIds(videos.text) : []),
      ...(rss?.status === 200 ? parseVideoIds(rss.text) : []),
    ]),
  };
}

// ---------- playlists ----------

export async function loadPlaylists(base: string): Promise<ChannelPlaylist[]> {
  const page = await ytFetch(`${base}/playlists`, PAGE_TIMEOUT_MS);
  if (!page || page.status !== 200) return [];
  const playlists = parsePlaylists(page.text).slice(0, 60);
  const deadline = Date.now() + 20_000;
  const views = await mapLimit(playlists, 6, deadline, async (playlist) => {
    const rss = await ytFetch(`https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(playlist.id)}`, RSS_TIMEOUT_MS);
    return rss?.status === 200 ? parseRssViews(rss.text) : null;
  });
  return playlists.map((playlist, index) => ({ ...playlist, playlistViews: views[index] ?? null }));
}

// ---------- visibility (cached 6h in memory + /tmp) ----------

type VisibilityEntry = { at: number; map: Record<string, Visibility> };
const visibilityMemory = new Map<string, VisibilityEntry>();

function visibilityFile(key: string) {
  return `/tmp/sozal-yt-vis-${key.replace(/[^\w-]/g, "_")}.json`;
}

async function readVisibilityCache(key: string): Promise<VisibilityEntry | null> {
  const memory = visibilityMemory.get(key);
  if (memory && Date.now() - memory.at < VISIBILITY_TTL_MS) return memory;
  try {
    const parsed = JSON.parse(await readFile(visibilityFile(key), "utf8")) as VisibilityEntry;
    if (parsed && typeof parsed.at === "number" && Date.now() - parsed.at < VISIBILITY_TTL_MS && parsed.map && typeof parsed.map === "object") {
      visibilityMemory.set(key, parsed);
      return parsed;
    }
  } catch {
    // no usable file cache
  }
  return null;
}

async function writeVisibilityCache(key: string, entry: VisibilityEntry) {
  visibilityMemory.set(key, entry);
  try {
    await writeFile(visibilityFile(key), JSON.stringify(entry));
  } catch {
    // /tmp not writable: memory cache only
  }
}

async function classifyWithApi(ids: string[], apiKey: string): Promise<Record<string, Visibility>> {
  const out: Record<string, Visibility> = {};
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
    const response = await ytFetch(`https://www.googleapis.com/youtube/v3/videos?part=status&id=${batch.join(",")}&key=${encodeURIComponent(apiKey)}`, PAGE_TIMEOUT_MS);
    if (response?.status !== 200) continue; // leave unknown rather than mislabel everything private
    try {
      const items = (JSON.parse(response.text) as { items?: Array<{ id: string; status?: { privacyStatus?: string } }> }).items ?? [];
      const found = new Map(items.map((item) => [item.id, item.status?.privacyStatus]));
      for (const id of batch) {
        const status = found.get(id);
        out[id] = status === "public" || status === "unlisted" ? status : "private";
      }
    } catch {
      // leave batch unknown
    }
  }
  return out;
}

async function classifyWithoutApi(ids: string[], listedIds: Set<string>): Promise<Record<string, Visibility>> {
  const out: Record<string, Visibility> = {};
  const deadline = Date.now() + VISIBILITY_BUDGET_MS;
  const embedded = await mapLimit(ids, 12, deadline, async (id) => {
    const response = await ytFetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}&format=json`, OEMBED_TIMEOUT_MS);
    return response?.status ?? 0;
  });
  const needWatch: string[] = [];
  ids.forEach((id, index) => {
    const status = embedded[index];
    if (status === 401 || status === 403 || status === 404) out[id] = "private";
    else if (status === 200) {
      if (listedIds.has(id)) out[id] = "public";
      else needWatch.push(id);
    } else out[id] = "unknown";
  });
  const watched = await mapLimit(needWatch, 8, deadline, async (id) => {
    const response = await ytFetch(`https://www.youtube.com/watch?v=${id}`, WATCH_TIMEOUT_MS);
    return response?.status === 200 ? (watchHtmlUnlisted(response.text) ? "unlisted" : "public") : "public";
  });
  needWatch.forEach((id, index) => {
    out[id] = (watched[index] as Visibility | undefined) ?? "public";
  });
  return out;
}

async function visibilityFor(cacheKey: string, ids: string[], listedIds: Set<string>, apiKey: string | null): Promise<Map<string, Visibility>> {
  const cached = await readVisibilityCache(cacheKey);
  const map: Record<string, Visibility> = { ...(cached?.map ?? {}) };
  // Re-check ids that are new, or that earlier came back unknown.
  const missing = ids.filter((id) => !map[id] || map[id] === "unknown");
  if (missing.length) {
    const fresh = apiKey ? await classifyWithApi(missing, apiKey) : await classifyWithoutApi(missing, listedIds);
    Object.assign(map, fresh);
    await writeVisibilityCache(cacheKey, { at: cached?.at ?? Date.now(), map });
  }
  return new Map(ids.filter((id) => map[id]).map((id) => [id, map[id]]));
}

// ---------- Sozal schedule ----------

/** Pass until to keep only SCHEDULED posts due between now and that date (the YouTube Schedule page); omit for the My Channel tab. */
export async function loadSchedule(workspaceId: string, options: { until?: Date; postIds?: string[] } = {}) {
  const targets = await prisma.postTarget.findMany({
    where: {
      socialAccount: { workspaceId, platform: "YOUTUBE" },
      post: options.postIds
        ? { workspaceId, id: { in: options.postIds }, dismissedAt: null }
        : options.until
        ? { workspaceId, dismissedAt: null, status: "SCHEDULED", scheduledAt: { gt: new Date(), lte: options.until } }
        : { workspaceId, dismissedAt: null, status: { in: ["DRAFT", "SCHEDULED"] } },
    },
    select: {
      status: true,
      captionOverride: true,
      socialAccount: { select: { id: true, displayName: true, username: true, disconnectedAt: true, connectedAt: true } },
      post: {
        select: {
          id: true,
          title: true,
          caption: true,
          status: true,
          scheduledAt: true,
          timezone: true,
          createdAt: true,
          media: {
            orderBy: { sortOrder: "asc" },
            select: { mediaAsset: { select: { id: true, kind: true, filename: true, contentType: true, sizeBytes: true, status: true, publicUrl: true, storageKey: true } } },
          },
        },
      },
    },
    orderBy: { post: { scheduledAt: "asc" } },
    take: 500,
  });
  // Prefer the caption of a still-connected YouTube account (that is the text YouTube receives).
  targets.sort((a, b) => Number(a.socialAccount.disconnectedAt !== null) - Number(b.socialAccount.disconnectedAt !== null));
  const now = Date.now();
  const seen = new Set<string>();
  const upcoming: ScheduledItem[] = [];
  const undatedDrafts: ScheduledItem[] = [];
  for (const target of targets) {
    const { post } = target;
    if (seen.has(post.id)) continue;
    seen.add(post.id);
    const samePost = targets.filter((other) => other.post.id === post.id);
    const ytCaption = samePost.map((other) => other.captionOverride?.trim()).find(Boolean) || post.caption;
    const parts = parseCaption(ytCaption);
    const title = post.title?.trim() || post.caption.split("\n")[0].slice(0, 100) || "Untitled";
    const media: ScheduledMedia[] = [];
    for (const { mediaAsset } of post.media) {
      const isVideo = mediaAsset.kind === "VIDEO" || mediaAsset.contentType.startsWith("video/");
      const probed = isVideo && mediaAsset.status === "ready" ? await probeMedia(mediaAsset.id, mediaAsset.storageKey, mediaAsset.sizeBytes).catch(() => ({ durationSec: null, resolution: null })) : { durationSec: null, resolution: null };
      media.push({
        id: mediaAsset.id,
        kind: mediaAsset.kind,
        filename: mediaAsset.filename,
        contentType: mediaAsset.contentType,
        sizeBytes: mediaAsset.sizeBytes,
        status: mediaAsset.status,
        url: mediaAsset.publicUrl,
        durationSec: probed.durationSec,
        resolution: probed.resolution,
        thumbnailUrl: isVideo && mediaAsset.status === "ready" ? `/api/channel/youtube/schedule-thumb/${mediaAsset.id}` : mediaAsset.contentType.startsWith("image/") ? mediaAsset.publicUrl : null,
      });
    }
    const item: ScheduledItem = {
      id: post.id,
      title,
      episode: parts.episode,
      caption: ytCaption.slice(0, 200),
      description: ytCaption,
      hashtags: parts.hashtags,
      fullVideo: parts.fullVideo,
      status: post.status,
      scheduledAt: post.scheduledAt ? post.scheduledAt.toISOString() : null,
      timezone: post.timezone,
      createdAt: post.createdAt.toISOString(),
      media,
      targets: samePost.map((other) => ({ account: other.socialAccount.displayName || other.socialAccount.username, accountId: other.socialAccount.id, status: other.status, connected: other.socialAccount.disconnectedAt === null })),
      publishVisibility: "public",
      repeats: [],
    };
    if (post.status === "SCHEDULED" && post.scheduledAt && post.scheduledAt.getTime() > now) upcoming.push(item);
    else undatedDrafts.push(item);
  }
  // Mark repeats against earlier items in the same list (read-only comparison).
  for (const list of [upcoming, undatedDrafts]) {
    list.forEach((item, index) => {
      const mediaIds = new Set(item.media.map((m) => m.id));
      for (const earlier of list.slice(0, index)) {
        const sameCaption = earlier.description.trim() === item.description.trim();
        const sameMedia = mediaIds.size > 0 && earlier.media.some((m) => mediaIds.has(m.id));
        if (sameCaption || sameMedia) item.repeats.push({ id: earlier.id, scheduledAt: earlier.scheduledAt, sameCaption, sameMedia });
      }
    });
  }
  return { upcoming, undatedDrafts };
}

// ---------- main ----------

/** The workspace (among those in scope) that owns the connected YouTube channel. Single-id scope returns that id. */
export async function resolveYoutubeWorkspaceId(workspaceIds: string[]): Promise<string | null> {
  if (workspaceIds.length <= 1) return workspaceIds[0] ?? null;
  const candidates = await prisma.socialAccount.findMany({
    where: { workspaceId: { in: workspaceIds }, platform: "YOUTUBE", disconnectedAt: null, postformeAccountId: { not: null } },
    select: { workspaceId: true, health: true, connectedAt: true },
  });
  return pickYoutubeWorkspaceId(workspaceIds, candidates);
}

async function pickAccount(workspaceId: string, accountId?: string) {
  const accounts = await prisma.socialAccount.findMany({
    where: { workspaceId, platform: "YOUTUBE", disconnectedAt: null, postformeAccountId: { not: null } },
    orderBy: { connectedAt: "desc" },
  });
  const chosen = accountId ? accounts.find((account) => account.id === accountId) : undefined;
  if (chosen) return chosen;
  return accounts.find((account) => account.health === "HEALTHY") ?? accounts[0] ?? null;
}

function asChannelId(value: unknown): string | null {
  return typeof value === "string" && /^UC[\w-]{22}$/.test(value) ? value : null;
}

/**
 * The channel's id when Post for Me did not give one. Only from facts about this account, never guessed from its
 * display name: that could show another person's channel.
 */
async function findChannelId(workspaceId: string, account: { id: string; username: string; displayName: string }): Promise<string | null> {
  const own = asChannelId(account.username);
  if (own) return own;

  // A video Sozal published there: YouTube says which channel it is on.
  const posted = await prisma.postTarget.findMany({
    where: { socialAccountId: account.id, status: "PUBLISHED", platformUrl: { not: null } },
    orderBy: { post: { publishedAt: "desc" } },
    select: { platformUrl: true },
    take: 3,
  });
  for (const { platformUrl } of posted) {
    const videoId = videoIdInUrl(platformUrl);
    if (!videoId) continue;
    const answer = await ytFetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`, OEMBED_TIMEOUT_MS);
    if (answer?.status !== 200) continue;
    let author: unknown;
    try {
      author = (JSON.parse(answer.text) as { author_url?: unknown }).author_url;
    } catch {
      continue;
    }
    if (typeof author !== "string" || !author.startsWith("https://www.youtube.com/")) continue;
    const inLink = asChannelId(author.split("/channel/")[1]);
    if (inLink) return inLink;
    const page = await ytFetch(author, PAGE_TIMEOUT_MS);
    const found = page?.status === 200 ? channelIdInPage(page.text) : null;
    if (found) return found;
  }

  // The same channel was added by link before it was connected with Google (My Channels already treats the two as one).
  const added = await prisma.youtubePublicChannel.findMany({ where: { workspaceId }, select: { channelId: true, handle: true, title: true } });
  const self = { workspaceId, channelId: null, handle: /^@?[\w.\-]{3,}$/.test(account.username) ? account.username : null, name: account.displayName || account.username };
  const same = added.filter((row) => isSameChannel(self, { workspaceId, channelId: row.channelId, handle: row.handle, name: row.title }));
  return same.length === 1 ? same[0].channelId : null;
}

async function build(workspaceId: string, account: NonNullable<Awaited<ReturnType<typeof pickAccount>>>): Promise<ChannelPayload> {
  const apiKey = await youtubeApiKey();
  let feedError: unknown = null;
  const { rows, complete } = await readFeedRows(account.postformeAccountId!, { maxPages: 20 }).catch((error: unknown) => {
    // A full list read minutes ago is better than the short public one.
    const last = payloadCache.get(`${workspaceId}:${account.id}`);
    if (last && last.value.videosFrom === "feed" && Date.now() - last.at < PAYLOAD_TTL_MS) throw error;
    feedError = error ?? new Error("The video list could not be read.");
    return { rows: [] as Record<string, unknown>[], complete: false };
  });

  const fromRows = rows
    .map((row) => (row.platform_data && typeof row.platform_data === "object" ? (row.platform_data as Record<string, unknown>) : {}))
    .map((data) => asChannelId(data.channel_id) ?? asChannelId(data.channelId))
    .find(Boolean);
  const remote = fromRows ? null : await liveAdapter.getAccount(account.postformeAccountId!).catch(() => null);
  const channelId =
    fromRows ??
    asChannelId(remote?.platformUserId) ??
    asChannelId(remote?.externalId) ??
    (rows.length === 0 ? await findChannelId(workspaceId, account).catch(() => null) : null);
  const handle = account.username.replace(/^@/, "");
  const base = channelId ? `https://www.youtube.com/channel/${channelId}` : `https://www.youtube.com/@${encodeURIComponent(handle)}`;
  const cacheKey = channelId ?? `handle-${handle}`;

  const [channel, listing, playlists, schedule] = await Promise.all([
    publicChannelInfo(base, channelId, apiKey),
    publicListing(base, channelId),
    loadPlaylists(base).catch(() => [] as ChannelPlaylist[]),
    loadSchedule(workspaceId).catch(() => ({ upcoming: [], undatedDrafts: [] })),
  ]);

  const ids = [...new Set(rows.map((row) => String(row.platform_post_id ?? row.id ?? "")).filter(Boolean))];
  const visibility = await visibilityFor(cacheKey, ids, listing.listedIds, apiKey).catch(() => new Map<string, Visibility>());
  let videos = normalizeFeedRows(rows, { shortIds: listing.shortIds, visibility });
  // Post for Me can answer with an empty list for a channel that has videos. Show what YouTube lists publicly instead.
  let videosFrom: ChannelPayload["videosFrom"] = "feed";
  if (videos.length === 0 && channelId && listing.videos.length > 0) {
    videos = listing.videos.map((video) => ({ ...video, studioUrl: `https://studio.youtube.com/video/${video.id}/edit` }));
    videosFrom = "public";
  }
  if (feedError && videos.length === 0) throw feedError;

  const summary = summarizeVideos(videos);
  const vis = { public: 0, unlisted: 0, private: 0, unknown: 0 };
  for (const video of videos) vis[video.visibility] += 1;
  const channelPath = channelId ? `https://www.youtube.com/channel/${channelId}` : channel.handle ? `https://www.youtube.com/${channel.handle}` : base;

  return {
    connected: true,
    key: `acct:${account.id}`,
    kind: "oauth",
    workspaceId,
    account: { id: account.id, displayName: account.displayName, username: account.username, health: account.health },
    channelId,
    channel: { ...channel, handle: channel.handle ?? `@${handle}`, channelName: channel.channelName ?? account.displayName, avatarUrl: channel.avatarUrl ?? account.avatarUrl },
    channelUrl: channelPath,
    studioUrl: channelId ? `https://studio.youtube.com/channel/${channelId}` : "https://studio.youtube.com",
    kpis: {
      ...summary,
      visibility: vis,
      playlistCount: playlists.length,
      playlistViews: playlists.reduce((total, playlist) => total + (playlist.playlistViews ?? 0), 0),
    },
    videos,
    videosFrom,
    playlists,
    feedComplete: complete && videosFrom === "feed",
    schedule: { ...schedule, hasNativeOAuth: false, hasYouTubeApiKey: Boolean(apiKey) },
    syncedAt: new Date().toISOString(),
  };
}

/** Connected YouTube accounts of a workspace (cheap DB read, no network). */
export async function listYoutubeAccounts(workspaceId: string) {
  const accounts = await prisma.socialAccount.findMany({
    where: { workspaceId, platform: "YOUTUBE", disconnectedAt: null, postformeAccountId: { not: null } },
    orderBy: { connectedAt: "desc" },
    select: { id: true, displayName: true, username: true, health: true },
  });
  return accounts;
}

/** The workspace's YouTube channel hub data. Cached 15 minutes per workspace/account; `refresh` re-syncs. */
export async function getChannelData(workspaceId: string, options: { refresh?: boolean; accountId?: string } = {}): Promise<ChannelResult> {
  await loadSettings();
  if (!env("POSTFORME_API_KEY")) return { connected: false };
  const account = await pickAccount(workspaceId, options.accountId);
  if (!account) return { connected: false };
  const key = `${workspaceId}:${account.id}`;
  if (!options.refresh) {
    const hit = payloadCache.get(key);
    if (hit && Date.now() - hit.at < PAYLOAD_TTL_MS) return hit.value;
  }
  const pending = inflight.get(key);
  if (pending) return pending;
  const job = build(workspaceId, account)
    .then((value) => {
      payloadCache.set(key, { at: Date.now(), value });
      return value;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}
