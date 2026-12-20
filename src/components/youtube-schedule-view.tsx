/* eslint-disable @next/next/no-img-element */
"use client";

import { CalendarClock, ExternalLink, Film, Loader2, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Row } from "@/components/channel/schedule-tab";
import type { ScheduledItem } from "@/components/channel/types";
import type { EpisodeResult, EpisodeSlot } from "@/lib/youtube/episode-feed";

export type YoutubeScheduleItem = ScheduledItem & { brand: string };

const RANGES = [14, 15, 30] as const;
const DAY_MS = 24 * 60 * 60 * 1000;
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

/** YYYY-MM-DD in Asia/Dhaka, the zone episodes are planned in. */
function dhakaDay(value: string | number) {
  return new Date(new Date(value).getTime() + DHAKA_OFFSET_MS).toISOString().slice(0, 10);
}

function dayLabel(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
}

function bdtTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Dhaka" }) + " BDT";
}

function SlotRow({ slot }: { slot: EpisodeSlot }) {
  const [failed, setFailed] = useState(false);
  return (
    <li className="flex gap-3 px-3 py-3 sm:gap-4 sm:px-4">
      <div className="relative flex aspect-video w-28 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-secondary text-muted-foreground sm:w-36">
        {slot.thumbnailUrl && !failed ? (
          <img src={slot.thumbnailUrl} alt={"Thumbnail: " + slot.episodeName} loading="lazy" className="h-full w-full object-cover" onError={() => setFailed(true)} />
        ) : (
          <div className="flex flex-col items-center gap-1 px-1 text-center">
            <Film className="size-5" aria-hidden />
            <span className="text-[10px] leading-tight">No thumbnail yet</span>
          </div>
        )}
        {slot.duration ? <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1 py-0.5 text-[10px] font-medium text-white">{slot.duration}</span> : null}
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Course: {slot.courseName}{slot.episodeNumber !== null ? " · Episode " + slot.episodeNumber : ""}</p>
            <p className="break-words text-sm font-semibold text-foreground">{slot.episodeName}</p>
          </div>
          <span className={"shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium " + (slot.status === "Scheduled" || slot.status === "Published" ? "border-primary/30 bg-primary/10 text-primary" : "border-amber-300 bg-amber-50 text-amber-800")}>{slot.status}</span>
        </div>
        <p className="text-xs text-ink-secondary">{bdtTime(slot.publishAtUtc)}</p>
        <div className="flex flex-wrap gap-1.5 text-[11px] text-ink-secondary">
          <span className="rounded-md border border-border bg-secondary/60 px-1.5 py-0.5"><span className="font-medium text-foreground">Length:</span> {slot.duration ?? "not recorded"}</span>
          {slot.sourceStatus ? <span className="rounded-md border border-border bg-secondary/60 px-1.5 py-0.5"><span className="font-medium text-foreground">Video:</span> {slot.sourceStatus.replace("_", " ")}</span> : null}
          {slot.proposed ? <span className="rounded-md border border-border bg-secondary/60 px-1.5 py-0.5">Proposed slot, awaiting approval</span> : null}
          {slot.videoUrl ? <a href={slot.videoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">Open video <ExternalLink className="size-3" aria-hidden /></a> : null}
        </div>
      </div>
    </li>
  );
}

export function YoutubeScheduleView({ episodes: initialEpisodes, items, widened, nowIso }: { episodes: EpisodeResult; items: YoutubeScheduleItem[]; widened: boolean; nowIso: string }) {
  const [range, setRange] = useState<(typeof RANGES)[number]>(14);
  const [episodes, setEpisodes] = useState<EpisodeResult>(initialEpisodes);
  const [busy, setBusy] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const now = new Date(nowIso).getTime();
  const today = dhakaDay(now);
  const lastDay = dhakaDay(now + (range - 1) * DAY_MS);

  async function refresh() {
    setBusy(true);
    setRefreshError(null);
    try {
      const response = await fetch("/api/youtube-schedule/episodes?refresh=1", { cache: "no-store" });
      if (!response.ok) throw new Error("Refresh failed (HTTP " + response.status + ").");
      setEpisodes((await response.json()) as EpisodeResult);
    } catch (error) {
      setRefreshError(error instanceof Error ? error.message : "Refresh failed.");
    } finally {
      setBusy(false);
    }
  }

  const slots = episodes.ok ? episodes.feed.slots.filter((slot) => slot.publishDay >= today && slot.publishDay <= lastDay) : [];
  const byDay = new Map<string, EpisodeSlot[]>();
  for (const slot of slots) byDay.set(slot.publishDay, [...(byDay.get(slot.publishDay) ?? []), slot]);
  const gaps: string[] = [];
  for (let i = 0; i < range; i += 1) {
    const day = dhakaDay(now + i * DAY_MS);
    if (!byDay.has(day)) gaps.push(day);
  }
  const statusCounts = new Map<string, number>();
  for (const slot of slots) statusCounts.set(slot.status, (statusCounts.get(slot.status) ?? 0) + 1);

  const dbInRange = items.filter((item) => item.scheduledAt && new Date(item.scheduledAt).getTime() <= now + range * DAY_MS);
  const dbByDay = new Map<string, YoutubeScheduleItem[]>();
  for (const item of dbInRange) {
    const key = dhakaDay(item.scheduledAt as string);
    dbByDay.set(key, [...(dbByDay.get(key) ?? []), item]);
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-semibold tracking-[-0.02em]">YouTube Schedule</h1>
          <p className="mt-1 text-sm text-ink-secondary">One episode a day on YouTube. Days and times are Asia/Dhaka (BDT).</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Days ahead" className="inline-flex overflow-hidden rounded-lg border border-border bg-card text-sm">
            {RANGES.map((value) => (
              <button key={value} type="button" onClick={() => setRange(value)} aria-pressed={range === value} className={"px-3 py-2 font-medium " + (range === value ? "bg-primary text-primary-foreground" : "text-ink-secondary hover:bg-secondary")}>
                {value} days
              </button>
            ))}
          </div>
          <button type="button" onClick={() => void refresh()} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-ink-secondary hover:bg-secondary disabled:opacity-60">
            {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <RefreshCw className="size-3.5" aria-hidden />} Refresh
          </button>
        </div>
      </header>
      {refreshError ? <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-ink">{refreshError}</p> : null}

      <section aria-label="Daily episode schedule" className="space-y-4">
        <h2 className="text-sm font-semibold text-foreground">Daily episode schedule (next {range} days)</h2>
        {!episodes.ok ? (
          <div role="alert" className="rounded-xl border border-danger-border bg-danger-soft p-4 text-sm text-danger-ink">
            <p className="font-semibold">Couldn&apos;t load the episode schedule feed.</p>
            <p className="mt-1">{episodes.error}</p>
            <p className="mt-1 text-xs">Source: {episodes.feedUrl}. Press Refresh to try again.</p>
          </div>
        ) : (
          <>
            {episodes.warning ? <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">{episodes.warning}</p> : null}
            {episodes.feed.note ? <p className="rounded-xl border border-border bg-card p-3 text-xs leading-5 text-ink-secondary">{episodes.feed.note}</p> : null}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {[
                ["Episodes", String(slots.length), "next " + range + " days"],
                ["Days covered", byDay.size + " / " + range, "one episode a day"],
                ["Days with no episode", String(gaps.length), gaps.length ? gaps.slice(0, 2).map((d) => d.slice(5)).join(", ") + (gaps.length > 2 ? "…" : "") : "none"],
                ["Status", [...statusCounts.entries()].map(([s, c]) => c + " " + s).join(", ") || "–", "from the feed"],
              ].map(([label, value, hint]) => (
                <div key={label} className="rounded-xl border border-border bg-card p-3">
                  <p className="text-xs text-muted-foreground">{label}</p>
                  <p className="mt-0.5 text-xl font-semibold text-foreground">{value}</p>
                  <p className="text-xs text-ink-secondary">{hint}</p>
                </div>
              ))}
            </div>
            {slots.length === 0 ? <p className="rounded-xl border border-border bg-card p-4 text-sm text-ink-secondary">No episodes are planned for the next {range} days.</p> : null}
            {[...byDay.keys()].sort().map((day) => (
              <div key={day}>
                <p className="mb-1.5 flex items-center gap-2 text-sm font-medium text-foreground">
                  <CalendarClock className="size-4 text-primary" aria-hidden />
                  {dayLabel(day)}
                  <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">{byDay.get(day)!.length} episode{byDay.get(day)!.length === 1 ? "" : "s"}</span>
                </p>
                <ul className="divide-y divide-border rounded-xl border border-border bg-card">
                  {byDay.get(day)!.map((slot) => <SlotRow key={slot.dayIndex + slot.publishAtUtc} slot={slot} />)}
                </ul>
              </div>
            ))}
            <p className="text-xs text-muted-foreground">
              Synced {new Date(episodes.fetchedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" })} BDT from{" "}
              <a href={episodes.sourceUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">home.esamay.live</a> (read-only, cached 5 minutes).
            </p>
          </>
        )}
      </section>

      <section aria-label="Scheduled in Sozal" className="space-y-3">
        <h2 className="text-sm font-semibold text-foreground">Already scheduled in Sozal ({dbInRange.length} in the next {range} days)</h2>
        {widened ? <p className="rounded-lg border border-border bg-card px-3 py-2 text-xs text-ink-secondary">The selected brand has no YouTube channel, so this shows the brand that does.</p> : null}
        {dbInRange.length === 0 ? (
          <p className="rounded-xl border border-border bg-card p-4 text-sm text-ink-secondary">No YouTube posts are scheduled in Sozal for the next {range} days.</p>
        ) : (
          [...dbByDay.keys()].sort().map((day) => (
            <div key={day}>
              <p className="mb-1.5 text-sm font-medium text-foreground">{dayLabel(day)}</p>
              <ul className="divide-y divide-border rounded-xl border border-border bg-card">
                {dbByDay.get(day)!.map((item) => <Row key={item.id} item={item} dated />)}
              </ul>
            </div>
          ))
        )}
        <p className="text-xs text-muted-foreground">
          Add or edit posts in <Link href="/dashboard" className="font-medium text-primary hover:underline">Publish</Link>. Drafts without a date are under <Link href="/dashboard/channel" className="font-medium text-primary hover:underline">My Channel</Link>.
        </p>
      </section>
    </div>
  );
}
