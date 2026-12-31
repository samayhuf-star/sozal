import type { ScheduledItem as ServerScheduledItem } from "@/lib/youtube/channel";
import type { ChannelVideo, ChannelPlaylist, Insights, PublicChannelInfo } from "@/lib/youtube/channel-core";
import type { ChannelTrends } from "@/lib/youtube/channel-trend";

export type { ScheduledMedia } from "@/lib/youtube/channel";
export type ScheduledItem = ServerScheduledItem;

export interface ChannelData {
  connected: true;
  /** acct:<id> (Google-connected) or pub:<id> (public sync). */
  key: string;
  kind: "oauth" | "public";
  workspaceId: string;
  account: { id: string; displayName: string; username: string; health: string };
  channel: PublicChannelInfo;
  channelUrl: string;
  studioUrl: string;
  kpis: {
    totalVideos: number;
    totalViews: number;
    totalLikes: number;
    totalComments: number;
    shortsCount: number;
    shortsViews: number;
    visibility: { public: number; unlisted: number; private: number; unknown: number };
    playlistCount: number;
    playlistViews: number;
  };
  videos: ChannelVideo[];
  playlists: ChannelPlaylist[];
  feedComplete: boolean;
  schedule: { upcoming: ScheduledItem[]; undatedDrafts: ScheduledItem[]; hasNativeOAuth: false; hasYouTubeApiKey: boolean };
  syncedAt: string;
  /** Change since yesterday; null when history could not be read. */
  trends: ChannelTrends | null;
}

export type InsightsResult = Insights & { source: "ai" | "fallback"; analyzed: number; scope: "selected" | "channel" };

export const fmt = (value: number | null | undefined) => (value === null || value === undefined ? "–" : value.toLocaleString("en-US"));

export function fmtDate(value: string | null) {
  if (!value) return "–";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "–" : date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}
