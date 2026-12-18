/* eslint-disable @next/next/no-img-element */
import { ExternalLink } from "lucide-react";

import { fmt, type ChannelData } from "@/components/channel/types";

export function PlaylistsTab({ data }: { data: ChannelData }) {
  if (data.playlists.length === 0) {
    return <p className="rounded-xl border border-border bg-card p-6 text-sm text-ink-secondary">No public playlists were found for this channel.</p>;
  }
  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {data.playlists.map((playlist) => (
          <a key={playlist.id} href={playlist.url} target="_blank" rel="noreferrer" className="group overflow-hidden rounded-xl border border-border bg-card shadow-sm transition-shadow hover:shadow-md">
            <div className="aspect-video bg-secondary">
              {playlist.thumbnail ? <img src={playlist.thumbnail} alt="" loading="lazy" className="size-full object-cover" /> : null}
            </div>
            <div className="p-3">
              <p className="line-clamp-2 text-sm font-medium text-foreground group-hover:text-primary">{playlist.title}</p>
              <p className="mt-1 flex items-center gap-1 text-xs text-ink-secondary">
                {playlist.videoCount === null ? "Videos –" : `${fmt(playlist.videoCount)} videos`} · {playlist.playlistViews === null ? "views –" : `${fmt(playlist.playlistViews)} views`}
                <ExternalLink className="ml-auto size-3.5" aria-hidden />
              </p>
            </div>
          </a>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">Playlist views add up the views in each playlist&apos;s public feed, which covers its most recent videos.</p>
    </div>
  );
}
