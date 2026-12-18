import type { ReactNode } from "react";

import { fmt, type ChannelData } from "@/components/channel/types";

function Card({ label, value, children }: { label: string; value: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <p className="text-xs font-medium text-ink-secondary">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-foreground">{value}</p>
      <div className="mt-1 text-xs leading-5 text-muted-foreground">{children}</div>
    </div>
  );
}

export function KpiStrip({ data }: { data: ChannelData }) {
  const { channel, kpis } = data;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
      <Card label="Subscribers" value={channel.subscribers === null ? "–" : fmt(channel.subscribers)}>
        {channel.subscribers === null ? "Not shown publicly" : "Public channel count"}
      </Card>
      <Card label="Total views" value={fmt(channel.publicViews ?? kpis.totalViews)}>
        {channel.publicViews !== null ? `Channel total · ${fmt(kpis.totalViews)} across synced videos` : "Across synced videos"}
      </Card>
      <Card label="Total videos" value={fmt(kpis.totalVideos)}>
        {fmt(kpis.visibility.public)} public · {fmt(kpis.visibility.unlisted)} unlisted · {fmt(kpis.visibility.private)} private
        {kpis.visibility.unknown > 0 ? ` · ${fmt(kpis.visibility.unknown)} unchecked` : ""}
      </Card>
      <Card label="Shorts" value={fmt(kpis.shortsCount)}>
        {fmt(kpis.shortsViews)} Shorts views
      </Card>
      <Card label="Playlists" value={fmt(kpis.playlistCount)}>
        {fmt(kpis.playlistViews)} playlist views
      </Card>
      <Card label="Engagement" value={fmt(kpis.totalLikes + kpis.totalComments)}>
        {fmt(kpis.totalLikes)} likes · {fmt(kpis.totalComments)} comments
      </Card>
    </div>
  );
}
