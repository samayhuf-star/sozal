import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import type { ReactNode } from "react";

import { fmt, type ChannelData } from "@/components/channel/types";
import { formatPercent, type ChannelTrends, type TrendKey } from "@/lib/youtube/channel-trend";

function sinceLabel(trends: ChannelTrends) {
  if (trends.isYesterday || !trends.since) return "since yesterday";
  return "since " + new Date(trends.since + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

function TrendLine({ trends, metric }: { trends: ChannelTrends | null; metric: TrendKey }) {
  if (!trends?.since) return null;
  const since = sinceLabel(trends);
  const trend = trends.changes[metric];
  if (!trend) return <p className="mt-1 text-xs text-muted-foreground">No comparison {since}</p>;
  if (trend.change === 0) {
    return <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground"><Minus className="size-3.5" aria-hidden />No change {since}</p>;
  }
  const up = trend.change > 0;
  const Arrow = up ? ArrowUp : ArrowDown;
  return (
    <p className="mt-1 flex flex-wrap items-center gap-x-1 text-xs">
      <span className={"inline-flex items-center gap-0.5 font-semibold " + (up ? "text-emerald-700 dark:text-emerald-300" : "text-danger-ink")}>
        <Arrow className="size-3.5" aria-hidden />
        <span className="sr-only">{up ? "Up" : "Down"}</span>
        {fmt(Math.abs(trend.change))}
        {trend.percent === null ? null : ` (${formatPercent(trend.percent)})`}
      </span>
      <span className="text-muted-foreground">{since}</span>
    </p>
  );
}

function Card({ label, value, trends, metric, children }: { label: string; value: string; trends: ChannelTrends | null; metric: TrendKey; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <p className="text-xs font-medium text-ink-secondary">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-foreground">{value}</p>
      <TrendLine trends={trends} metric={metric} />
      <div className="mt-1 text-xs leading-5 text-muted-foreground">{children}</div>
    </div>
  );
}

export function KpiStrip({ data }: { data: ChannelData }) {
  const { channel, kpis, trends } = data;
  return (
    <div className="space-y-2">
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
      <Card label="Subscribers" metric="subscribers" trends={trends} value={channel.subscribers === null ? "–" : fmt(channel.subscribers)}>
        {channel.subscribers === null ? "Not shown publicly" : "Public channel count"}
      </Card>
      <Card label="Total views" metric="totalViews" trends={trends} value={fmt(channel.publicViews ?? kpis.totalViews)}>
        {channel.publicViews !== null ? `Channel total · ${fmt(kpis.totalViews)} across synced videos` : "Across synced videos"}
      </Card>
      <Card label="Total videos" metric="totalVideos" trends={trends} value={fmt(kpis.totalVideos)}>
        {fmt(kpis.visibility.public)} public · {fmt(kpis.visibility.unlisted)} unlisted · {fmt(kpis.visibility.private)} private
        {kpis.visibility.unknown > 0 ? ` · ${fmt(kpis.visibility.unknown)} unchecked` : ""}
      </Card>
      <Card label="Shorts" metric="shorts" trends={trends} value={fmt(kpis.shortsCount)}>
        {fmt(kpis.shortsViews)} Shorts views
      </Card>
      <Card label="Playlists" metric="playlists" trends={trends} value={fmt(kpis.playlistCount)}>
        {fmt(kpis.playlistViews)} playlist views
      </Card>
      <Card label="Engagement" metric="engagement" trends={trends} value={fmt(kpis.totalLikes + kpis.totalComments)}>
        {fmt(kpis.totalLikes)} likes · {fmt(kpis.totalComments)} comments
      </Card>
    </div>
    {trends && !trends.since ? <p className="text-xs text-muted-foreground">Daily changes show here from tomorrow, once there is a full day to compare with.</p> : null}
    </div>
  );
}
