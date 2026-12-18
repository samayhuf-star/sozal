/* eslint-disable @next/next/no-img-element */
"use client";

import { ExternalLink, Loader2, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { InsightsTab } from "@/components/channel/insights-tab";
import { KpiStrip } from "@/components/channel/kpi-strip";
import { PlaylistsTab } from "@/components/channel/playlists-tab";
import { ScheduleTab } from "@/components/channel/schedule-tab";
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

export function ChannelHub() {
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
      const response = await fetch(`/api/channel/youtube${refresh ? "?refresh=1" : ""}`, { cache: "no-store" });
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
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void load(false);
  }, [load]);

  const analyze = useCallback(async (ids: string[]) => {
    setAnalyzing(true);
    setInsightError(null);
    try {
      const response = await fetch("/api/channel/youtube/insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(ids.length ? { videoIds: ids } : {}),
      });
      if (!response.ok) throw new Error(await errorText(response));
      setInsights((await response.json()) as InsightsResult);
    } catch (caught) {
      setInsightError(caught instanceof Error ? caught.message : "Could not generate insights.");
    } finally {
      setAnalyzing(false);
    }
  }, []);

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
      <div className="rounded-xl border border-border bg-card p-8 text-center">
        <h1 className="text-lg font-semibold text-foreground">My Channel</h1>
        <p className="mt-2 text-sm text-ink-secondary">Connect a YouTube channel to see all your videos, Shorts and playlists here.</p>
        <Link href="/dashboard/accounts" className="mt-4 inline-block rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary-hover">Connect YouTube</Link>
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
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center gap-3">
        {data.channel.avatarUrl ? <img src={data.channel.avatarUrl} alt="" className="size-12 rounded-full bg-secondary object-cover" /> : null}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-semibold tracking-tight text-foreground">{name}</h1>
          <p className="text-sm text-ink-secondary">
            {data.channel.handle} · Synced {new Date(data.syncedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href={data.channelUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-foreground hover:bg-secondary">YouTube channel <ExternalLink className="size-3.5" aria-hidden /></a>
          <a href={data.studioUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-foreground hover:bg-secondary">YouTube Studio <ExternalLink className="size-3.5" aria-hidden /></a>
          <button type="button" onClick={() => void load(true)} disabled={syncing} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-60">
            <RefreshCw className={`size-3.5 ${syncing ? "animate-spin" : ""}`} aria-hidden />
            {syncing ? "Syncing…" : "Sync now"}
          </button>
        </div>
      </header>
      {error ? <p role="alert" className="rounded-xl border border-danger-border bg-danger-soft p-3 text-sm text-danger-ink">{error}</p> : null}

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
    </div>
  );
}
