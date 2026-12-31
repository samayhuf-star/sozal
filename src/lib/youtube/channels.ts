import "server-only";

import { prisma } from "@/lib/db";
import { recordChannelDay } from "@/lib/youtube/channel-history";
import {
  getChannelData,
  loadPlaylists,
  publicChannelInfo,
  youtubeApiKey,
  ytFetch,
  PAGE_TIMEOUT_MS,
  PAYLOAD_TTL_MS,
  RSS_TIMEOUT_MS,
  type ChannelPayload,
  type ChannelResult,
} from "@/lib/youtube/channel";
import { summarizeVideos, type ChannelPlaylist } from "@/lib/youtube/channel-core";
import {
  canOpenChannel,
  channelKey,
  isSameChannel,
  MAX_PUBLIC_CHANNELS_PER_BRAND,
  mergeChannelList,
  parseChannelInput,
  parseChannelKey,
  type ChannelListItem,
} from "@/lib/youtube/channel-keys";
import { withVideoLengths } from "@/lib/youtube/video-lengths";
import { buildPublicVideos, parsePublicVideoPage, parseRssEntries } from "@/lib/youtube/public-videos";

/** Channels (connected with Google and quick-added) for the brands in scope. Database only, no network: safe for the sidebar. */
export async function listChannels(workspaces: Array<{ id: string; name: string }>): Promise<ChannelListItem[]> {
  if (workspaces.length === 0) return [];
  const ids = workspaces.map((workspace) => workspace.id);
  const names = new Map(workspaces.map((workspace) => [workspace.id, workspace.name]));
  const [accounts, publics] = await Promise.all([
    prisma.socialAccount.findMany({
      where: { workspaceId: { in: ids }, platform: "YOUTUBE", disconnectedAt: null, postformeAccountId: { not: null } },
      orderBy: { connectedAt: "asc" },
      select: { id: true, workspaceId: true, displayName: true, username: true, avatarUrl: true, health: true },
    }),
    prisma.youtubePublicChannel.findMany({
      where: { workspaceId: { in: ids } },
      orderBy: { createdAt: "asc" },
      select: { id: true, workspaceId: true, channelId: true, handle: true, title: true, avatarUrl: true },
    }),
  ]);
  const oauth: ChannelListItem[] = accounts.map((account) => ({
    key: channelKey("oauth", account.id),
    kind: "oauth",
    id: account.id,
    workspaceId: account.workspaceId,
    brandName: names.get(account.workspaceId) ?? "",
    name: account.displayName || account.username,
    // Post for Me stores the channel name here for YouTube; only a real handle (no spaces) is shown as one.
    handle: /^@?[\w.\-]{3,}$/.test(account.username) ? `@${account.username.replace(/^@/, "")}` : null,
    avatarUrl: account.avatarUrl,
    channelId: /^UC[\w-]{22}$/.test(account.username) ? account.username : null,
    health: account.health,
  }));
  const pub: ChannelListItem[] = publics.map((row) => ({
    key: channelKey("public", row.id),
    kind: "public",
    id: row.id,
    workspaceId: row.workspaceId,
    brandName: names.get(row.workspaceId) ?? "",
    name: row.title,
    handle: row.handle ? (row.handle.startsWith("@") ? row.handle : `@${row.handle}`) : null,
    avatarUrl: row.avatarUrl,
    channelId: row.channelId,
    health: "PUBLIC",
  }));
  return mergeChannelList(oauth, pub);
}

// ---------- adding a channel by handle / link ----------

const CHANNEL_ID_IN_HTML = [/"externalId":"(UC[\w-]{22})"/, /<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/, /"channelId":"(UC[\w-]{22})"/];

export type AddPublicResult =
  | { ok: true; channel: ChannelListItem; alreadyAdded: boolean }
  | { ok: false; error: string; code: "VALIDATION" | "NOT_FOUND" | "UPSTREAM_FAILED" | "CONFLICT" };

/** Look the channel up on YouTube's public pages (only youtube.com URLs built from a validated id/handle are ever fetched). */
export async function resolvePublicChannel(raw: string): Promise<
  { ok: true; channelId: string; handle: string | null; title: string; avatarUrl: string | null } | { ok: false; error: string; code: "VALIDATION" | "NOT_FOUND" | "UPSTREAM_FAILED" }
> {
  const parsed = parseChannelInput(raw);
  if (!parsed.ok) return { ok: false, error: parsed.error, code: "VALIDATION" };
  let channelId: string | null = "channelId" in parsed ? parsed.channelId : null;
  const handle: string | null = "handle" in parsed ? parsed.handle : null;
  if (!channelId) {
    const url = "handle" in parsed
      ? `https://www.youtube.com/@${encodeURIComponent(parsed.handle)}`
      : "legacy" in parsed
      ? `https://www.youtube.com/${parsed.legacy.type}/${encodeURIComponent(parsed.legacy.name)}`
      : null;
    if (!url) return { ok: false, error: "Enter a YouTube @handle or channel link.", code: "VALIDATION" };
    const page = await ytFetch(url, PAGE_TIMEOUT_MS);
    if (!page) return { ok: false, error: "Could not reach YouTube. Try again in a minute.", code: "UPSTREAM_FAILED" };
    if (page.status === 404) return { ok: false, error: "No YouTube channel was found for that handle or link.", code: "NOT_FOUND" };
    if (page.status !== 200) return { ok: false, error: "YouTube did not answer. Try again in a minute.", code: "UPSTREAM_FAILED" };
    for (const pattern of CHANNEL_ID_IN_HTML) {
      const match = pattern.exec(page.text);
      if (match) {
        channelId = match[1];
        break;
      }
    }
    if (!channelId) return { ok: false, error: "No YouTube channel was found for that handle or link.", code: "NOT_FOUND" };
  }
  const apiKey = await youtubeApiKey();
  const info = await publicChannelInfo(`https://www.youtube.com/channel/${channelId}`, channelId, apiKey);
  if (!info.channelName && !info.handle && !handle) {
    const probe = await ytFetch(`https://www.youtube.com/channel/${channelId}`, PAGE_TIMEOUT_MS);
    if (!probe || probe.status === 404) return { ok: false, error: "No YouTube channel was found for that handle or link.", code: "NOT_FOUND" };
  }
  const resolvedHandle = (info.handle ?? handle ?? "").replace(/^@/, "") || null;
  return { ok: true, channelId, handle: resolvedHandle, title: info.channelName ?? (resolvedHandle ? `@${resolvedHandle}` : channelId), avatarUrl: info.avatarUrl };
}

export async function addPublicChannel(workspaceId: string, workspaceName: string, userId: string, raw: string): Promise<AddPublicResult> {
  const resolved = await resolvePublicChannel(raw);
  if (!resolved.ok) return resolved;
  const existing = await prisma.youtubePublicChannel.findUnique({ where: { workspaceId_channelId: { workspaceId, channelId: resolved.channelId } } });
  const toItem = (row: { id: string; channelId: string; handle: string | null; title: string; avatarUrl: string | null }): ChannelListItem => ({
    key: channelKey("public", row.id),
    kind: "public",
    id: row.id,
    workspaceId,
    brandName: workspaceName,
    name: row.title,
    handle: row.handle ? `@${row.handle.replace(/^@/, "")}` : null,
    avatarUrl: row.avatarUrl,
    channelId: row.channelId,
    health: "PUBLIC",
  });
  if (existing) return { ok: true, channel: toItem(existing), alreadyAdded: true };

  // Already connected with Google under this brand? Then open that one instead of adding a public copy.
  const accounts = await prisma.socialAccount.findMany({
    where: { workspaceId, platform: "YOUTUBE", disconnectedAt: null, postformeAccountId: { not: null } },
    select: { id: true, displayName: true, username: true, avatarUrl: true, health: true },
  });
  const candidate = { workspaceId, channelId: resolved.channelId, handle: resolved.handle, name: resolved.title };
  const connected = accounts.find((account) =>
    isSameChannel(
      { workspaceId, channelId: /^UC[\w-]{22}$/.test(account.username) ? account.username : null, handle: /^@?[\w.\-]{3,}$/.test(account.username) ? account.username : null, name: account.displayName || account.username },
      candidate,
    ),
  );
  if (connected) {
    return {
      ok: true,
      alreadyAdded: true,
      channel: { key: channelKey("oauth", connected.id), kind: "oauth", id: connected.id, workspaceId, brandName: workspaceName, name: connected.displayName || connected.username, handle: resolved.handle ? `@${resolved.handle}` : null, avatarUrl: connected.avatarUrl, channelId: resolved.channelId, health: connected.health },
    };
  }

  const count = await prisma.youtubePublicChannel.count({ where: { workspaceId } });
  if (count >= MAX_PUBLIC_CHANNELS_PER_BRAND) return { ok: false, code: "VALIDATION", error: `A brand can have up to ${MAX_PUBLIC_CHANNELS_PER_BRAND} quick-added channels. Remove one first.` };
  const row = await prisma.youtubePublicChannel.create({
    data: { workspaceId, channelId: resolved.channelId, handle: resolved.handle, title: resolved.title.slice(0, 200), avatarUrl: resolved.avatarUrl, addedById: userId },
  });
  return { ok: true, channel: toItem(row), alreadyAdded: false };
}

// ---------- public (no Google sign-in) channel data ----------

const publicCache = new Map<string, { at: number; value: ChannelPayload }>();
const publicInflight = new Map<string, Promise<ChannelPayload>>();

type PublicRow = { id: string; workspaceId: string; channelId: string; handle: string | null; title: string; avatarUrl: string | null };

async function buildPublic(row: PublicRow): Promise<ChannelPayload> {
  const apiKey = await youtubeApiKey();
  const base = `https://www.youtube.com/channel/${row.channelId}`;
  const [info, videosPage, shortsPage, rss, playlists] = await Promise.all([
    publicChannelInfo(base, row.channelId, apiKey),
    ytFetch(`${base}/videos`, PAGE_TIMEOUT_MS),
    ytFetch(`${base}/shorts`, PAGE_TIMEOUT_MS),
    ytFetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(row.channelId)}`, RSS_TIMEOUT_MS),
    loadPlaylists(base).catch(() => [] as ChannelPlaylist[]),
  ]);
  const videos = await withVideoLengths(buildPublicVideos({
    videos: videosPage?.status === 200 ? parsePublicVideoPage(videosPage.text, false) : [],
    shorts: shortsPage?.status === 200 ? parsePublicVideoPage(shortsPage.text, true) : [],
    rss: rss?.status === 200 ? parseRssEntries(rss.text) : [],
  }), apiKey);
  const summary = summarizeVideos(videos);
  const vis = { public: videos.length, unlisted: 0, private: 0, unknown: 0 };
  const handle = (info.handle ?? row.handle ?? "").replace(/^@/, "") || null;
  const name = info.channelName ?? row.title;
  const avatarUrl = info.avatarUrl ?? row.avatarUrl;
  await prisma.youtubePublicChannel
    .update({ where: { id: row.id }, data: { lastSyncedAt: new Date(), title: name.slice(0, 200), handle, avatarUrl } })
    .catch(() => null);
  return {
    connected: true,
    key: channelKey("public", row.id),
    kind: "public",
    workspaceId: row.workspaceId,
    account: { id: row.id, displayName: name, username: handle ?? row.channelId, health: "PUBLIC" },
    channelId: row.channelId,
    channel: { ...info, channelName: name, handle: handle ? `@${handle}` : null, avatarUrl },
    channelUrl: base,
    studioUrl: "https://studio.youtube.com",
    kpis: {
      ...summary,
      visibility: vis,
      playlistCount: playlists.length,
      playlistViews: playlists.reduce((total, playlist) => total + (playlist.playlistViews ?? 0), 0),
    },
    videos,
    playlists,
    feedComplete: false,
    schedule: { upcoming: [], undatedDrafts: [], hasNativeOAuth: false, hasYouTubeApiKey: Boolean(apiKey) },
    syncedAt: new Date().toISOString(),
  };
}

export async function getPublicChannelData(row: PublicRow, options: { refresh?: boolean } = {}): Promise<ChannelPayload> {
  if (!options.refresh) {
    const hit = publicCache.get(row.id);
    if (hit && Date.now() - hit.at < PAYLOAD_TTL_MS) return hit.value;
  }
  const pending = publicInflight.get(row.id);
  if (pending) return pending;
  const job = buildPublic(row)
    .then(async (value) => {
      publicCache.set(row.id, { at: Date.now(), value });
      await recordChannelDay(value);
      return value;
    })
    .finally(() => publicInflight.delete(row.id));
  publicInflight.set(row.id, job);
  return job;
}

/** Channel hub data for one channel key, only for brands the caller may see. Null when the key is unknown or out of scope. */
export async function getChannelPayloadByKey(key: string, allowedWorkspaceIds: string[], options: { refresh?: boolean } = {}): Promise<ChannelResult | null> {
  const parsed = parseChannelKey(key);
  if (!parsed) return null;
  if (parsed.kind === "oauth") {
    const account = await prisma.socialAccount.findFirst({
      where: { id: parsed.id, workspaceId: { in: allowedWorkspaceIds }, platform: "YOUTUBE", disconnectedAt: null, postformeAccountId: { not: null } },
      select: { id: true, workspaceId: true },
    });
    if (!account || !canOpenChannel(account, allowedWorkspaceIds)) return null;
    return getChannelData(account.workspaceId, { refresh: options.refresh, accountId: account.id });
  }
  const row = await prisma.youtubePublicChannel.findFirst({ where: { id: parsed.id, workspaceId: { in: allowedWorkspaceIds } } });
  if (!row || !canOpenChannel(row, allowedWorkspaceIds)) return null;
  return getPublicChannelData(row, { refresh: options.refresh });
}

// ---------- cron: sync every channel ----------

export interface SyncOutcome {
  key: string;
  kind: "oauth" | "public";
  workspaceId: string;
  channel: string | null;
  connected: boolean | null;
  syncedAt?: string;
  subscribers?: number | null;
  totalViews?: number;
  totalVideos?: number;
  shorts?: number;
  playlists?: number;
  engagement?: number;
  videosLoaded?: number;
  error?: string;
  skipped?: boolean;
}

/** Re-runs the "Sync now" sync for every active channel: each Google-connected account and each quick-added channel. */
export async function syncAllChannels(deadline: number): Promise<SyncOutcome[]> {
  const [accounts, publics] = await Promise.all([
    prisma.socialAccount.findMany({
      where: { platform: "YOUTUBE", disconnectedAt: null, postformeAccountId: { not: null } },
      orderBy: { connectedAt: "asc" },
      select: { id: true, workspaceId: true, displayName: true },
    }),
    prisma.youtubePublicChannel.findMany({ orderBy: { createdAt: "asc" } }),
  ]);
  const outcomes: SyncOutcome[] = [];
  const summarize = (data: ChannelPayload) => ({
    connected: true as const,
    syncedAt: data.syncedAt,
    subscribers: data.channel.subscribers,
    totalViews: data.channel.publicViews ?? data.kpis.totalViews,
    totalVideos: data.kpis.totalVideos,
    shorts: data.kpis.shortsCount,
    playlists: data.kpis.playlistCount,
    engagement: data.kpis.totalLikes + data.kpis.totalComments,
    videosLoaded: data.videos.length,
  });
  for (const account of accounts) {
    const key = channelKey("oauth", account.id);
    const base = { key, kind: "oauth" as const, workspaceId: account.workspaceId, channel: account.displayName };
    if (Date.now() > deadline) {
      outcomes.push({ ...base, connected: null, skipped: true });
      continue;
    }
    try {
      const data = await getChannelData(account.workspaceId, { refresh: true, accountId: account.id });
      outcomes.push(data.connected ? { ...base, ...summarize(data) } : { ...base, connected: false });
    } catch (error) {
      outcomes.push({ ...base, connected: null, error: error instanceof Error ? error.message : String(error) });
    }
  }
  for (const row of publics) {
    const base = { key: channelKey("public", row.id), kind: "public" as const, workspaceId: row.workspaceId, channel: row.title };
    if (Date.now() > deadline) {
      outcomes.push({ ...base, connected: null, skipped: true });
      continue;
    }
    try {
      outcomes.push({ ...base, ...summarize(await getPublicChannelData(row, { refresh: true })) });
    } catch (error) {
      outcomes.push({ ...base, connected: null, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return outcomes;
}

