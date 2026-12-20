"use client";

import { Plus } from "lucide-react";
import Link from "next/link";

import { BrandAvatar } from "@/components/brand-avatar";
import type { ChannelListItem } from "@/lib/youtube/channel-keys";

/** Pill bar above the channel: every added channel, the open one highlighted, plus "+ Add channel". */
export function ChannelSwitcher({ channels, activeKey, showBrand, onAdd }: { channels: ChannelListItem[]; activeKey: string | null; showBrand: boolean; onAdd: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="navigation" aria-label="Switch channel">
      {channels.map((channel) => {
        const active = channel.key === activeKey;
        return (
          <Link
            key={channel.key}
            href={`/dashboard/channel?channel=${encodeURIComponent(channel.key)}`}
            aria-current={active ? "page" : undefined}
            className={`inline-flex max-w-[16rem] items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${active ? "border-primary bg-primary/10 text-foreground" : "border-border bg-card text-ink-secondary hover:bg-secondary hover:text-foreground"}`}
          >
            <BrandAvatar name={channel.name} logoUrl={channel.avatarUrl} size="xs" />
            <span className="truncate">{channel.name}</span>
            {showBrand ? <span className="hidden truncate text-[10px] text-muted-foreground sm:inline">{channel.brandName}</span> : null}
            <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${channel.kind === "oauth" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-secondary text-ink-secondary"}`}>{channel.kind === "oauth" ? "OAuth" : "Public"}</span>
          </Link>
        );
      })}
      <button type="button" onClick={onAdd} className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-primary/60 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/10">
        <Plus className="size-3.5" aria-hidden />Add channel
      </button>
    </div>
  );
}
