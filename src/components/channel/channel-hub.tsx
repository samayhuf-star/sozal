/* eslint-disable @next/next/no-img-element */
"use client";

import { ExternalLink, Loader2, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { AddChannelDialog } from "@/components/channel/add-channel-dialog";
import { ChannelSwitcher } from "@/components/channel/channel-switcher";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ChannelListItem } from "@/lib/youtube/channel-keys";
import { InsightsTab } from "@/components/channel/insights-tab";
import { KpiStrip } from "@/components/channel/kpi-strip";
import { PlaylistsTab } from "@/components/channel/playlists-tab";
import { ScheduleTab } from "@/components/channel/schedule-tab";
import { ShareSwitch } from "@/components/channel/share-switch";
import type { ChannelData, InsightsResult } from "@/components/channel/types";
import { VideosTab } from "@/components/channel/videos-tab";

type Tab = "videos" | "playlists" | "schedule" | "insights";
const TABS: Array<{ id: Tab; label: string }> = [
  { id: "videos", label: "Videos" },
  { id: "playlists", label: "Playlists" },
  { id: "schedule", label: "Schedule" },
  { id: "insights", label: "AI Insights" },
];

async function errorText(response: Response) {
  const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
  return body?.error?.message ?? "Something went wrong. Try again.";
}

interface ChannelListResponse {
  channels: ChannelListItem[];
  targetWorkspaceId: string;
  targetBrandName: string;
  showBrand: boolean;
  canManage: boolean;
}

export interface ChannelNotice {
  added?: string;
  connected?: string;
  network?: string;
  reason?: string;
}

export function ChannelHub({ channelKey, openAdd, notice }: { channelKey: string | null; openAdd: boolean; notice?: ChannelNotice }) {
  const router = useRouter();
  const [list, setList] = useState<ChannelListResponse | null>(null);
  const [addOpen, setAddOpen] = useState(openAdd);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [data, setData] = useState<ChannelData | null>(null);
  const [connected, setConnected] = useState(true);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("videos");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [insights, setInsights] = useState<InsightsResult | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [insightError, setInsightError] = useState<string | null>(null);
  const started = useRef(false);

  const load = useCallback(async (refresh: boolean) => {
    setError(null);
    if (refresh) setSyncing(true);
    try {
      const query = new URLSearchParams();
      if (channelKey) query.set("channel", channelKey);
      if (refresh) query.set("refresh", "1");
      const response = await fetch(`/api/channel/youtube${query.size ? `?${query.toString()}` : ""}`, { cache: "no-store" });
      if (!response.ok) throw new Error(await errorText(response));
      const body = (await response.json()) as ChannelData | { connected: false };
      if (!body.connected) setConnected(false);
      else {
        setConnected(true);
        setData(body);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load your channel.");
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  }, [channelKey]);

  const loadList = useCallback(async () => {
    try {
      const response = await fetch("/api/channel/list", { cache: "no-store" });
      if (response.ok) setList((await response.json()) as ChannelListResponse);
    } catch {
      // the switcher is optional: the channel itself still loads
    }
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void load(false);
    void loadList();
  }, [load, loadList]);

  // Only quick-added channels exist (nothing connected with Google yet): open the first one instead of the empty screen.
  useEffect(() => {
    if (!loading && !connected && !channelKey && list && list.channels.length > 0) {
      router.replace(`/dashboard/channel?channel=${encodeURIComponent(list.channels[0].key)}`);
    }
  }, [loading, connected, channelKey, list, router]);

  const removeChannel = useCallback(async (key: string) => {
    setRemoving(true);
    try {
      const response = await fetch("/api/channel/remove", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key }) });
      if (!response.ok) throw new Error(await errorText(response));
      toast.success("Channel removed from Sozal. Nothing was changed on YouTube.");
      setRemoveOpen(false);
      router.replace("/dashboard/channel");
      router.refresh();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not remove that channel.");
    } finally {
      setRemoving(false);
    }
  }, [router]);

  const insightsChannel = data?.key;
  const analyze = useCallback(async (ids: string[]) => {
    setAnalyzing(true);
    setInsightError(null);
    try {
      const response = await fetch("/api/channel/youtube/insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(ids.length ? { videoIds: ids } : {}), ...(insightsChannel ? { channel: insightsChannel } : {}) }),
      });
      if (!response.ok) throw new Error(await errorText(response));
      setInsights((await response.json()) as InsightsResult);
    } catch (caught) {
      setInsightError(caught instanceof Error ? caught.message : "Could not generate insights.");
    } finally {
      setAnalyzing(false);
    }
  }, [insightsChannel]);

  const noticeBanner = <NoticeBanner notice={notice} />;
  const addDialog = (
    <AddChannelDialog open={addOpen} onOpenChange={setAddOpen} workspaceId={list?.targetWorkspaceId ?? null} brandName={list?.targetBrandName ?? null} canManage={list?.canManage ?? true} upgradeName={data?.kind === "public" ? data.channel.channelName : null} />
  );

  if (loading) {
    return (
      <div className="space-y-3" aria-busy="true">
        <div className="h-16 animate-pulse rounded-xl bg-secondary" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <div key={i} className="h-24 animate-pulse rounded-xl bg-secondary" />)}</div>
        <p className="flex items-center gap-2 text-sm text-ink-secondary"><Loader2 className="size-4 animate-spin" aria-hidden />Syncing your channel. The first load can take up to a minute.</p>
      </div>
    );
  }

  if (!connected) {
    return (
      <div className="space-y-4">
        {noticeBanner}
        <div className="rounded-xl border border-border bg-card p-8 text-center">
          <h1 className="text-lg font-semibold text-foreground">My Channels</h1>
          <p className="mt-2 text-sm text-ink-secondary">Add your YouTube channels to see all their videos, Shorts and playlists here. Connect with Google, or quick-add any public channel by @handle or link.</p>
          <button type="button" onClick={() => setAddOpen(true)} className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary-hover"><Plus className="size-4" aria-hidden />Add channel</button>
        </div>
        {addDialog}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-xl border border-danger-border bg-danger-soft p-6 text-sm text-danger-ink" role="alert">
        {error ?? "Could not load your channel."}{" "}
        <button type="button" onClick={() => void load(false)} className="font-medium underline">Try again</button>
      </div>
    );
  }

  const name = data.channel.channelName ?? data.account.displayName;
  const isPublic = data.kind === "public";
  const switcherChannels = list?.channels ?? [];
  const activeKey = data.key ?? channelKey;
  return (
    <div className="space-y-5">
      {noticeBanner}
      <ChannelSwitcher channels={switcherChannels} activeKey={activeKey} showBrand={list?.showBrand ?? false} onAdd={() => setAddOpen(true)} />
      <header className="flex flex-wrap items-center gap-3">
        {data.channel.avatarUrl ? <img src={data.channel.avatarUrl} alt="" className="size-12 rounded-full bg-secondary object-cover" /> : null}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-semibold tracking-tight text-foreground">{name}</h1>
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-ink-secondary">
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${isPublic ? "bg-secondary text-ink-secondary" : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"}`}>{isPublic ? "Public sync" : "Connected (OAuth)"}</span>
            {data.channel.handle} · Synced {new Date(data.syncedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href={data.channelUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-foreground hover:bg-secondary">YouTube channel <ExternalLink className="size-3.5" aria-hidden /></a>
          {isPublic ? null : <a href={data.studioUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-foreground hover:bg-secondary">YouTube Studio <ExternalLink className="size-3.5" aria-hidden /></a>}
          <button type="button" onClick={() => void load(true)} disabled={syncing} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-60">
            <RefreshCw className={`size-3.5 ${syncing ? "animate-spin" : ""}`} aria-hidden />
            {syncing ? "Syncing…" : "Sync now"}
          </button>
          {(list?.canManage ?? true) ? (
            <button type="button" onClick={() => setRemoveOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-danger-border px-3 py-2 text-xs font-medium text-danger-ink hover:bg-danger-soft"><Trash2 className="size-3.5" aria-hidden />Remove</button>
          ) : null}
        </div>
      </header>
      {error ? <p role="alert" className="rounded-xl border border-danger-border bg-danger-soft p-3 text-sm text-danger-ink">{error}</p> : null}
      {isPublic ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-secondary/60 p-3 text-xs leading-5 text-ink-secondary">
          <p className="min-w-0 flex-1">
            <strong className="text-foreground">Public sync.</strong> Showing what YouTube lists publicly (the latest videos and Shorts, views and playlists). Likes, comments, private/unlisted videos and Studio need a Google connection.
          </p>
          <button type="button" onClick={() => setAddOpen(true)} className="shrink-0 rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground hover:bg-primary-hover">Upgrade to Google (OAuth)</button>
        </div>
      ) : null}

      {!isPublic && data.videosFrom === "public" ? (
        <p role="status" className="rounded-xl border border-border bg-secondary/60 p-3 text-xs leading-5 text-ink-secondary">
          <strong className="text-foreground">Public list.</strong> Post for Me sent no videos for this channel, so this shows what YouTube lists publicly: the latest videos and Shorts with their views. Likes, comments, private and unlisted videos are missing.
        </p>
      ) : null}
      {!isPublic && data.videos.length === 0 ? (
        <p role="status" className="rounded-xl border border-border bg-secondary/60 p-3 text-xs leading-5 text-ink-secondary">
          {data.channelId
            ? "Post for Me sent no videos for this channel, and its public YouTube page shows none either."
            : "Post for Me sent no videos for this channel and did not say which YouTube channel it is, so its public page could not be read."}
        </p>
      ) : null}

      <ShareSwitch channelKey={data.key} />

      <KpiStrip data={data} />

      <div role="tablist" aria-label="Channel sections" className="flex gap-1 overflow-x-auto border-b border-border">
        {TABS.map((item) => (
          <button key={item.id} role="tab" type="button" aria-selected={tab === item.id} onClick={() => setTab(item.id)} className={`-mb-px shrink-0 border-b-2 px-4 py-2 text-sm font-medium transition-colors ${tab === item.id ? "border-primary text-foreground" : "border-transparent text-ink-secondary hover:text-foreground"}`}>
            {item.label}
          </button>
        ))}
      </div>

      {tab === "videos" ? (
        <VideosTab
          data={data}
          selected={selected}
          setSelected={setSelected}
          onAnalyze={() => {
            setTab("insights");
            void analyze([...selected]);
          }}
        />
      ) : null}
      {tab === "playlists" ? <PlaylistsTab data={data} /> : null}
      {tab === "schedule" ? <ScheduleTab data={data} /> : null}
      {tab === "insights" ? (
        <InsightsTab selectedCount={selected.size} loading={analyzing} error={insightError} result={insights} onGenerate={() => void analyze([...selected])} onClearSelection={() => setSelected(new Set())} />
      ) : null}
      {addDialog}
      <Dialog open={removeOpen} onOpenChange={(next) => { if (!removing) setRemoveOpen(next); }}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>Remove {name} from Sozal?</DialogTitle>
            <DialogDescription>
              {isPublic
                ? "This forgets the channel in Sozal. Nothing is changed on YouTube."
                : "This disconnects the channel from Sozal. Posts scheduled to it will not be published. Nothing is deleted on YouTube, and your other channels stay connected."}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRemoveOpen(false)} disabled={removing} className="h-9 rounded-lg border border-border px-3 text-xs font-medium text-foreground hover:bg-secondary disabled:opacity-60">Cancel</button>
            <button type="button" onClick={() => void removeChannel(data.key)} disabled={removing} className="inline-flex h-9 items-center gap-2 rounded-lg bg-danger px-3 text-xs font-medium text-white hover:opacity-90 disabled:opacity-60">
              {removing ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null}Remove channel
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function NoticeBanner({ notice }: { notice?: ChannelNotice }) {
  if (!notice) return null;
  if (notice.added === "1") return <p role="status" className="rounded-xl border border-border bg-secondary p-3 text-sm text-foreground">Channel connected. It now shows in My Channels.</p>;
  if (notice.added === "same") {
    return <p role="status" className="rounded-xl border border-border bg-secondary p-3 text-sm text-foreground">That Google login brought back a channel that is already connected, so nothing new was added. Press Add channel again and, in Google&apos;s picker, choose a different account or channel.</p>;
  }
  if (notice.connected === "failed") {
    return <p role="alert" className="rounded-xl border border-danger-border bg-danger-soft p-3 text-sm text-danger-ink">The channel could not be connected{notice.reason ? `: ${notice.reason}` : "."} Try again.</p>;
  }
  return null;
}
