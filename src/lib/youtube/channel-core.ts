/** Pure helpers for the My Channel hub: normalising, parsing, filtering, CSV, insights fallback (no server-only, unit tested). */

export type Visibility = "public" | "unlisted" | "private" | "unknown";

export interface ChannelVideo {
  id: string;
  title: string;
  caption: string;
  thumbnail: string;
  url: string;
  studioUrl: string;
  postedAt: string | null;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  estimatedMinutesWatched: number;
  averageViewDuration: number;
  averageViewPercentage: number;
  subscribersGained: number;
  subscribersLost: number;
  videosAddedToPlaylists: number;
  isShort: boolean;
  /** Null until YouTube has been asked (always for private videos). */
  durationSec: number | null;
  /** False while isShort is only a guess from the title, link and listing page. */
  formKnown: boolean;
  visibility: Visibility;
}

export interface ChannelPlaylist {
  id: string;
  title: string;
  thumbnail: string | null;
  videoCount: number | null;
  url: string;
  playlistViews: number | null;
}

export interface PublicChannelInfo {
  channelName: string | null;
  handle: string | null;
  subscribers: number | null;
  subscribersText: string | null;
  publicViews: number | null;
  publicViewsText: string | null;
  publicVideoCount: number | null;
  publicVideoCountText: string | null;
  avatarUrl: string | null;
}

export interface VideoFilters {
  search: string;
  visibility: Visibility | "all";
  type: "all" | "video" | "short";
  viewsLt: number | null;
  viewsGt: number | null;
}

export type VideoSort = "views-desc" | "views-asc" | "date-desc" | "date-asc" | "likes-desc" | "comments-desc";

export const EMPTY_FILTERS: VideoFilters = { search: "", visibility: "all", type: "all", viewsLt: null, viewsGt: null };

// ---------- feed row normalisation ----------

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function num(source: Record<string, unknown>, keys: string[]): number {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim())) return Number(value.trim());
  }
  return 0;
}

function visibilityOf(value: unknown): Visibility | null {
  const text = typeof value === "string" ? value.toLowerCase() : "";
  return text === "public" || text === "unlisted" || text === "private" ? text : null;
}

export function normalizeFeedRow(
  row: unknown,
  options: { shortIds?: ReadonlySet<string>; visibility?: ReadonlyMap<string, Visibility> } = {},
): ChannelVideo | null {
  const r = record(row);
  const data = record(r.platform_data);
  const info = record(r.post_info);
  const metrics = record(r.metrics);
  const id = str(r.platform_post_id) ?? str(info.id) ?? str(r.id);
  if (!id) return null;
  const caption = str(r.caption) ?? str(r.description) ?? "";
  const title = str(data.title) ?? str(r.title) ?? (caption ? caption.split("\n")[0].slice(0, 120) : null) ?? "Untitled";
  const firstMedia = Array.isArray(r.media) ? record(r.media[0]) : {};
  const platformUrl = str(r.platform_url) ?? str(info.url);
  const isShort =
    Boolean(options.shortIds?.has(id)) ||
    Boolean(platformUrl && /\/shorts\//i.test(platformUrl)) ||
    /#shorts\b/i.test(`${title} ${caption}`);
  const fromRow = visibilityOf(data.privacy_status) ?? visibilityOf(data.visibility) ?? visibilityOf(r.privacy_status);
  return {
    id,
    title,
    caption,
    thumbnail: str(firstMedia.thumbnail_url) ?? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    url: platformUrl ?? `https://www.youtube.com/watch?v=${id}`,
    studioUrl: `https://studio.youtube.com/video/${id}/edit`,
    postedAt: str(r.posted_at) ?? str(r.published_at) ?? str(r.created_at) ?? str(info.posted_at),
    views: num(metrics, ["views", "view_count", "video_views"]),
    likes: num(metrics, ["likes", "like_count"]),
    comments: num(metrics, ["comments", "comment_count"]),
    shares: num(metrics, ["shares", "share_count"]),
    estimatedMinutesWatched: num(metrics, ["estimated_minutes_watched", "estimatedMinutesWatched"]),
    averageViewDuration: num(metrics, ["average_view_duration", "averageViewDuration"]),
    averageViewPercentage: num(metrics, ["average_view_percentage", "averageViewPercentage"]),
    subscribersGained: num(metrics, ["subscribers_gained", "subscribersGained"]),
    subscribersLost: num(metrics, ["subscribers_lost", "subscribersLost"]),
    videosAddedToPlaylists: num(metrics, ["videos_added_to_playlists", "videosAddedToPlaylists"]),
    isShort,
    durationSec: null,
    formKnown: isShort,
    visibility: options.visibility?.get(id) ?? fromRow ?? "unknown",
  };
}

/** De-duplicates by video id (first wins) and normalises. */
export function normalizeFeedRows(
  rows: unknown[],
  options: { shortIds?: ReadonlySet<string>; visibility?: ReadonlyMap<string, Visibility> } = {},
): ChannelVideo[] {
  const seen = new Set<string>();
  const out: ChannelVideo[] = [];
  for (const row of rows) {
    const video = normalizeFeedRow(row, options);
    if (!video || seen.has(video.id)) continue;
    seen.add(video.id);
    out.push(video);
  }
  return out;
}

// ---------- public YouTube page parsing ----------

/** "1.2K subscribers" -> 1200, "12,345 views" -> 12345, "No views" -> 0. */
export function parseCount(text: string | null | undefined): number | null {
  if (!text) return null;
  const match = /(\d[\d,]*(?:\.\d+)?)\s*([KMB])?/i.exec(text);
  if (!match) return /^no\b/i.test(text.trim()) ? 0 : null;
  const base = Number(match[1].replace(/,/g, ""));
  if (!Number.isFinite(base)) return null;
  const mult = { K: 1e3, M: 1e6, B: 1e9 }[(match[2] ?? "").toUpperCase() as "K" | "M" | "B"] ?? 1;
  return Math.round(base * mult);
}

function unescapeJson(text: string) {
  try {
    return JSON.parse(`"${text}"`) as string;
  } catch {
    return text;
  }
}

function firstMatch(html: string, patterns: RegExp[]): string | null {
  for (const pattern of patterns) {
    const match = pattern.exec(html);
    if (match?.[1]) return unescapeJson(match[1]);
  }
  return null;
}

export function parseChannelAbout(html: string): PublicChannelInfo {
  const name = firstMatch(html, [/<meta property="og:title" content="([^"]+)"/, /"channelMetadataRenderer":\{"title":"((?:[^"\\]|\\.)+)"/]);
  const avatar = firstMatch(html, [/<meta property="og:image" content="([^"]+)"/, /"avatar":\{"thumbnails":\[\{"url":"([^"]+)"/]);
  const handle = firstMatch(html, [/"canonicalBaseUrl":"\/(@[^"]+)"/, /"vanityChannelUrl":"https?:\/\/www\.youtube\.com\/(@[^"]+)"/, /"channelHandle":"(@[^"]+)"/]);
  const subscribersText = firstMatch(html, [
    /"subscriberCountText":\{(?:"accessibility":\{[^}]*\},)?"simpleText":"([^"]+)"/,
    /"subscriberCountText":"([^"]+)"/,
    /"content":"([\d.,]+[KMB]? subscribers?)"/,
  ]);
  const publicViewsText = firstMatch(html, [/"viewCountText":"([^"]*views?)"/, /"viewCountText":\{"simpleText":"([^"]+)"/, /"([\d,]+ views)"/]);
  const publicVideoCountText = firstMatch(html, [/"videoCountText":"([^"]+)"/, /"videoCountText":\{"simpleText":"([^"]+)"/, /"content":"([\d,]+ videos?)"/, /"([\d,]+ videos)"/]);
  return {
    channelName: name,
    handle,
    subscribers: parseCount(subscribersText),
    subscribersText,
    publicViews: parseCount(publicViewsText),
    publicViewsText,
    publicVideoCount: parseCount(publicVideoCountText),
    publicVideoCountText,
    avatarUrl: avatar,
  };
}

/** Video ids listed on a public /shorts, /videos page or RSS feed. */
export function parseVideoIds(html: string): string[] {
  const ids = new Set<string>();
  for (const pattern of [/"videoId":"([\w-]{11})"/g, /\/shorts\/([\w-]{11})/g, /<yt:videoId>([\w-]{11})<\/yt:videoId>/g]) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(html))) ids.add(match[1]);
  }
  return [...ids];
}

export function extractInitialData(html: string): unknown {
  const start = html.search(/ytInitialData\s*=\s*\{/);
  if (start < 0) return null;
  const from = html.indexOf("{", start);
  let depth = 0;
  let inString = false;
  for (let i = from; i < html.length; i += 1) {
    const ch = html[i];
    if (inString) {
      if (ch === "\\") i += 1;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(from, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function textOfNode(node: unknown): string | null {
  const n = record(node);
  if (typeof node === "string") return node;
  return str(n.simpleText) ?? str(n.content) ?? (Array.isArray(n.runs) ? n.runs.map((run) => str(record(run).text) ?? "").join("") || null : null);
}

function collectStrings(node: unknown, out: string[], depth = 0) {
  if (depth > 12 || out.length > 200) return;
  if (typeof node === "string") out.push(node);
  else if (Array.isArray(node)) node.forEach((item) => collectStrings(item, out, depth + 1));
  else if (node && typeof node === "object") Object.values(node).forEach((item) => collectStrings(item, out, depth + 1));
}

function lastImage(node: unknown): string | null {
  let found: string | null = null;
  const walk = (value: unknown, depth: number) => {
    if (depth > 12) return;
    if (Array.isArray(value)) value.forEach((item) => walk(item, depth + 1));
    else if (value && typeof value === "object") {
      const v = value as Record<string, unknown>;
      const url = str(v.url);
      if (url && /^https?:/.test(url) && /ytimg|ggpht|googleusercontent/.test(url)) found = url;
      Object.values(v).forEach((item) => walk(item, depth + 1));
    }
  };
  walk(node, 0);
  return found;
}

/** Playlists from a public /playlists page (ytInitialData), supporting both renderer generations. */
export function parsePlaylists(html: string): ChannelPlaylist[] {
  const data = extractInitialData(html);
  if (!data) return [];
  const out = new Map<string, ChannelPlaylist>();
  const add = (id: string | null, title: string | null, thumbnail: string | null, count: number | null) => {
    if (!id || !title || out.has(id)) return;
    out.set(id, { id, title, thumbnail, videoCount: count, url: `https://www.youtube.com/playlist?list=${id}`, playlistViews: null });
  };
  const countFrom = (node: unknown) => {
    const strings: string[] = [];
    collectStrings(node, strings);
    const hit = strings.find((text) => /^\d[\d,]*\s+videos?$/i.test(text.trim()));
    return hit ? parseCount(hit) : null;
  };
  const walk = (node: unknown, depth: number) => {
    if (depth > 40) return;
    if (Array.isArray(node)) return node.forEach((item) => walk(item, depth + 1));
    if (!node || typeof node !== "object") return;
    const n = node as Record<string, unknown>;
    if (typeof n.playlistId === "string" && n.title) {
      add(n.playlistId, textOfNode(n.title), lastImage(n.thumbnail ?? n.thumbnails), parseCount(textOfNode(n.videoCountShortText) ?? textOfNode(n.videoCountText)) ?? countFrom(n));
    } else if (n.contentType === "LOCKUP_CONTENT_TYPE_PLAYLIST" && typeof n.contentId === "string") {
      const meta = record(record(n.metadata).lockupMetadataViewModel);
      add(n.contentId, textOfNode(meta.title), lastImage(n.contentImage), countFrom(n.contentImage) ?? countFrom(n.metadata));
    }
    Object.values(n).forEach((item) => walk(item, depth + 1));
  };
  walk(data, 0);
  return [...out.values()];
}

/** Sum of the views in a public RSS feed (`<media:statistics views="N"/>`). */
export function parseRssViews(xml: string): number | null {
  let total = 0;
  let any = false;
  const pattern = /<media:statistics views="(\d+)"/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(xml))) {
    total += Number(match[1]);
    any = true;
  }
  return any ? total : null;
}

/** True when a watch page marks the video unlisted. */
export function watchHtmlUnlisted(html: string) {
  return /"isUnlisted"\s*:\s*true/.test(html);
}

// ---------- filtering, sorting, CSV ----------

export function filterVideos(videos: ChannelVideo[], filters: VideoFilters): ChannelVideo[] {
  const query = filters.search.trim().toLowerCase();
  return videos.filter((video) => {
    if (query && !video.title.toLowerCase().includes(query)) return false;
    if (filters.visibility !== "all" && video.visibility !== filters.visibility) return false;
    if (filters.type === "short" && !video.isShort) return false;
    if (filters.type === "video" && video.isShort) return false;
    if (filters.viewsLt !== null && !(video.views < filters.viewsLt)) return false;
    if (filters.viewsGt !== null && !(video.views > filters.viewsGt)) return false;
    return true;
  });
}

function time(video: ChannelVideo) {
  const t = video.postedAt ? Date.parse(video.postedAt) : NaN;
  return Number.isNaN(t) ? 0 : t;
}

export function sortVideos(videos: ChannelVideo[], sort: VideoSort): ChannelVideo[] {
  const copy = [...videos];
  const by: Record<VideoSort, (a: ChannelVideo, b: ChannelVideo) => number> = {
    "views-desc": (a, b) => b.views - a.views,
    "views-asc": (a, b) => a.views - b.views,
    "date-desc": (a, b) => time(b) - time(a),
    "date-asc": (a, b) => time(a) - time(b),
    "likes-desc": (a, b) => b.likes - a.likes,
    "comments-desc": (a, b) => b.comments - a.comments,
  };
  return copy.sort(by[sort]);
}

export function countBy(videos: ChannelVideo[]) {
  return {
    all: videos.length,
    public: videos.filter((v) => v.visibility === "public").length,
    unlisted: videos.filter((v) => v.visibility === "unlisted").length,
    private: videos.filter((v) => v.visibility === "private").length,
    shorts: videos.filter((v) => v.isShort).length,
    videos: videos.filter((v) => !v.isShort).length,
  };
}

function csvCell(value: string | number | boolean | null) {
  let text = value === null ? "" : String(value);
  // Neutralise spreadsheet formula injection from titles.
  if (/^[=+\-@\t\r]/.test(text) && typeof value === "string") text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const CSV_HEADERS = ["Video ID", "Title", "Type", "Duration (seconds)", "Visibility", "Published", "Views", "Likes", "Comments", "Shares", "Watch URL", "Studio URL"] as const;

export function videosToCsv(videos: ChannelVideo[]): string {
  const lines = [CSV_HEADERS.join(",")];
  for (const v of videos) {
    lines.push(
      [v.id, v.title, v.isShort ? "Short" : "Video", v.durationSec, v.visibility, v.postedAt, v.views, v.likes, v.comments, v.shares, v.url, v.studioUrl].map(csvCell).join(","),
    );
  }
  return lines.join("\r\n");
}

// ---------- KPIs and insights ----------

export function summarizeVideos(videos: ChannelVideo[]) {
  const sum = (list: ChannelVideo[], key: "views" | "likes" | "comments") => list.reduce((total, v) => total + v[key], 0);
  const shorts = videos.filter((v) => v.isShort);
  const long = videos.filter((v) => !v.isShort);
  const avg = (list: ChannelVideo[]) => (list.length ? Math.round(sum(list, "views") / list.length) : 0);
  return {
    totalVideos: videos.length,
    totalViews: sum(videos, "views"),
    totalLikes: sum(videos, "likes"),
    totalComments: sum(videos, "comments"),
    shortsCount: shorts.length,
    shortsViews: sum(shorts, "views"),
    longCount: long.length,
    longViews: sum(long, "views"),
    avgShortViews: avg(shorts),
    avgLongViews: avg(long),
  };
}

export interface Insights {
  summary: string;
  doingGood: Array<{ title: string; reason: string; videoId?: string }>;
  doingBad: Array<{ title: string; reason: string; videoId?: string }>;
  nextSteps: Array<{ action: string; impact: string; priority: "high" | "medium" | "low" }>;
}

const n = (value: number) => value.toLocaleString("en-US");

/** Deterministic insights from the numbers alone, used when the AI is unavailable. */
export function fallbackInsights(videos: ChannelVideo[]): Insights {
  if (videos.length === 0) {
    return { summary: "No videos to analyze yet.", doingGood: [], doingBad: [], nextSteps: [{ action: "Publish your first video", impact: "Gives Sozal data to analyze.", priority: "high" }] };
  }
  const s = summarizeVideos(videos);
  const byViews = sortVideos(videos, "views-desc");
  const top = byViews.slice(0, Math.min(3, byViews.length));
  const bottom = byViews.length > 3 ? byViews.slice(-Math.min(3, byViews.length - 3)).reverse() : [];
  const engagement = (v: ChannelVideo) => (v.views > 0 ? (v.likes + v.comments) / v.views : 0);
  const doingGood = top.map((v) => ({
    title: v.title,
    reason: `${n(v.views)} views, ${n(v.likes)} likes and ${n(v.comments)} comments${v.views > 0 ? ` (${(engagement(v) * 100).toFixed(1)}% engagement)` : ""}.`,
    videoId: v.id,
  }));
  const doingBad = bottom.map((v) => ({ title: v.title, reason: `Only ${n(v.views)} views against a channel average of ${n(Math.round(s.totalViews / s.totalVideos))}.`, videoId: v.id }));
  const nextSteps: Insights["nextSteps"] = [];
  if (s.shortsCount > 0 && s.longCount > 0) {
    const shortsWin = s.avgShortViews >= s.avgLongViews;
    nextSteps.push({
      action: shortsWin ? "Publish more Shorts and link them to your long-form videos" : "Prioritize long-form videos; use Shorts as teasers",
      impact: `Shorts average ${n(s.avgShortViews)} views versus ${n(s.avgLongViews)} for long-form.`,
      priority: "high",
    });
  }
  if (top[0]) nextSteps.push({ action: `Make a follow-up to "${top[0].title}"`, impact: "Repeats the topic or format that already works best.", priority: "high" });
  if (bottom[0]) nextSteps.push({ action: "Refresh titles and thumbnails on the lowest-view videos", impact: `${bottom.length} videos are well below your average.`, priority: "medium" });
  const quiet = videos.filter((v) => v.views >= 100 && v.comments === 0).length;
  if (quiet > 0) nextSteps.push({ action: "End videos with a question to prompt comments", impact: `${n(quiet)} videos with 100+ views have no comments.`, priority: "low" });
  return {
    summary: `${n(s.totalVideos)} videos with ${n(s.totalViews)} views, ${n(s.totalLikes)} likes and ${n(s.totalComments)} comments. ${n(s.shortsCount)} are Shorts (${n(s.shortsViews)} views).`,
    doingGood,
    doingBad,
    nextSteps,
  };
}

/** Coerces whatever the AI returned into the Insights shape, or null if unusable. */
export function sanitizeInsights(raw: unknown, validIds: ReadonlySet<string>): Insights | null {
  const r = record(raw);
  const summary = str(r.summary);
  if (!summary) return null;
  const items = (value: unknown) =>
    (Array.isArray(value) ? value : [])
      .map((item) => {
        const o = record(item);
        const title = str(o.title);
        const reason = str(o.reason);
        const videoId = str(o.videoId);
        return title && reason ? { title: title.slice(0, 160), reason: reason.slice(0, 400), ...(videoId && validIds.has(videoId) ? { videoId } : {}) } : null;
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .slice(0, 6);
  const steps = (Array.isArray(r.nextSteps) ? r.nextSteps : [])
    .map((item) => {
      const o = record(item);
      const action = str(o.action);
      const impact = str(o.impact);
      const p = typeof o.priority === "string" ? o.priority.toLowerCase() : "";
      return action && impact ? { action: action.slice(0, 200), impact: impact.slice(0, 300), priority: (p === "high" || p === "low" ? p : "medium") as "high" | "medium" | "low" } : null;
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .slice(0, 6);
  const good = items(r.doingGood);
  const bad = items(r.doingBad);
  if (!good.length && !bad.length && !steps.length) return null;
  return { summary: summary.slice(0, 600), doingGood: good, doingBad: bad, nextSteps: steps };
}

export interface YoutubeAccountCandidate {
  workspaceId: string;
  health: string;
  connectedAt: Date | string | number;
}

/**
 * Which workspace's YouTube channel to show for the workspaces in scope (membership order).
 * Prefers a HEALTHY account, then the most recently connected. With no YouTube account at all,
 * falls back to the first workspace id (null when the scope is empty).
 */
export function pickYoutubeWorkspaceId(workspaceIds: string[], candidates: YoutubeAccountCandidate[]): string | null {
  if (workspaceIds.length <= 1) return workspaceIds[0] ?? null;
  const inScope = candidates.filter((c) => workspaceIds.includes(c.workspaceId));
  const time = (c: YoutubeAccountCandidate) => new Date(c.connectedAt).getTime();
  const ranked = [...inScope].sort((a, b) => Number(b.health === "HEALTHY") - Number(a.health === "HEALTHY") || time(b) - time(a));
  return ranked[0]?.workspaceId ?? workspaceIds[0];
}
