/** Pure maths for the "since yesterday" arrows on the My Channels cards (no server-only, unit tested). */

export const TREND_KEYS = ["subscribers", "totalViews", "totalVideos", "shorts", "playlists", "engagement"] as const;
export type TrendKey = (typeof TREND_KEYS)[number];
export type ChannelMetrics = Record<TrendKey, number | null>;

/** "Yesterday" is an India day, like the rest of the brand's schedule. */
export const TREND_TIMEZONE = "Asia/Kolkata";
/** If a day was missed, compare with the newest reading at most this many days old, and say so. */
export const TREND_LOOKBACK_DAYS = 7;

export interface Trend {
  change: number;
  /** Null when the earlier number was 0, where a percentage means nothing. */
  percent: number | null;
}

export interface ChannelTrends {
  /** YYYY-MM-DD of the reading compared with; null until there is an earlier day. */
  since: string | null;
  isYesterday: boolean;
  changes: Record<TrendKey, Trend | null>;
}

interface MetricSource {
  kind: "oauth" | "public";
  feedComplete: boolean;
  videos: Array<{ visibility: string; formKnown: boolean }>;
  channel: { subscribers: number | null; publicViews: number | null };
  kpis: { totalVideos: number; totalLikes: number; totalComments: number; shortsCount: number; playlistCount: number };
}

/**
 * The numbers worth comparing between days. Anything the sync did not fully read is null: a half-loaded video list
 * or a failed playlist page would otherwise look like a real drop.
 */
export function channelMetrics(data: MetricSource): ChannelMetrics {
  // Quick-added channels only list their latest videos, so their video totals are never comparable.
  const full = data.kind === "oauth" && data.feedComplete && data.kpis.totalVideos > 0;
  // Until nearly every readable video is confirmed, the Shorts count still moves because of us, not the channel.
  // A few (premieres, live streams) may never be readable, so 2% may stay open.
  const open = data.videos.filter((video) => !video.formKnown && video.visibility !== "private").length;
  const settled = open <= data.videos.length * 0.02;
  return {
    subscribers: data.channel.subscribers,
    totalViews: data.channel.publicViews,
    totalVideos: full ? data.kpis.totalVideos : null,
    shorts: full && settled ? data.kpis.shortsCount : null,
    playlists: data.kpis.playlistCount > 0 ? data.kpis.playlistCount : null,
    engagement: full ? data.kpis.totalLikes + data.kpis.totalComments : null,
  };
}

export function trend(current: number | null, earlier: number | null): Trend | null {
  if (current === null || earlier === null) return null;
  const change = current - earlier;
  return { change, percent: earlier === 0 ? (change === 0 ? 0 : null) : (change / earlier) * 100 };
}

export function buildTrends(current: ChannelMetrics, earlier: { day: string; metrics: ChannelMetrics } | null, yesterday: string): ChannelTrends {
  return {
    since: earlier?.day ?? null,
    isYesterday: earlier?.day === yesterday,
    changes: Object.fromEntries(TREND_KEYS.map((key) => [key, earlier ? trend(current[key], earlier.metrics[key]) : null])) as ChannelTrends["changes"],
  };
}

/** "0.4%", "<0.1%", "12%". Always positive: the arrow carries the direction. */
export function formatPercent(percent: number) {
  const size = Math.abs(percent);
  if (size === 0) return "0%";
  if (size < 0.1) return "<0.1%";
  return (size >= 10 ? Math.round(size).toLocaleString("en-US") : String(Math.round(size * 10) / 10)) + "%";
}
