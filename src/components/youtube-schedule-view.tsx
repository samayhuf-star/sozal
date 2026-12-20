"use client";

import { CalendarClock } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Row } from "@/components/channel/schedule-tab";
import type { ScheduledItem } from "@/components/channel/types";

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

export function YoutubeScheduleView({ items, widened, nowIso }: { items: YoutubeScheduleItem[]; widened: boolean; nowIso: string }) {
  const [range, setRange] = useState<(typeof RANGES)[number]>(14);
  const now = new Date(nowIso).getTime();
  const inRange = items.filter((item) => item.scheduledAt && new Date(item.scheduledAt).getTime() <= now + range * DAY_MS);

  const byDay = new Map<string, YoutubeScheduleItem[]>();
  for (const item of inRange) {
    const key = dhakaDay(item.scheduledAt as string);
    byDay.set(key, [...(byDay.get(key) ?? []), item]);
  }
  // One episode a day is the plan: list the days in the window that have none.
  const gaps: string[] = [];
  // Today is skipped: its episode may already be out.
  for (let i = 1; i < range; i += 1) {
    const day = dhakaDay(now + i * DAY_MS);
    if (!byDay.has(day)) gaps.push(day);
  }
  const multi = [...byDay.entries()].filter(([, list]) => list.length > 1);
  const days = [...byDay.keys()].sort();

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-semibold tracking-[-0.02em]">YouTube Schedule</h1>
          <p className="mt-1 text-sm text-ink-secondary">Daily episodes scheduled to auto-post on YouTube. Days are Asia/Dhaka (BDT); each time also shows your local time.</p>
        </div>
        <div role="group" aria-label="Days ahead" className="inline-flex overflow-hidden rounded-lg border border-border bg-card text-sm">
          {RANGES.map((value) => (
            <button key={value} type="button" onClick={() => setRange(value)} aria-pressed={range === value} className={"px-3 py-2 font-medium " + (range === value ? "bg-primary text-primary-foreground" : "text-ink-secondary hover:bg-secondary")}>
              {value} days
            </button>
          ))}
        </div>
      </header>
      {widened ? <p className="rounded-lg border border-border bg-card px-3 py-2 text-xs text-ink-secondary">The selected brand has no YouTube channel, so this shows the brand that does.</p> : null}

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ["Episodes scheduled", String(inRange.length), "next " + range + " days"],
          ["Days covered", String(byDay.size) + " / " + range, "one episode a day"],
          ["Days with no episode", String(gaps.length), gaps.length ? gaps.slice(0, 2).map((d) => d.slice(5)).join(", ") + (gaps.length > 2 ? "…" : "") : "none"],
          ["Days with 2+", String(multi.length), multi.length ? "check duplicates" : "none"],
        ].map(([label, value, hint]) => (
          <div key={label} className="rounded-xl border border-border bg-card p-3">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-0.5 text-2xl font-semibold text-foreground">{value}</p>
            <p className="text-xs text-ink-secondary">{hint}</p>
          </div>
        ))}
      </section>

      {inRange.length === 0 ? (
        <p className="rounded-xl border border-border bg-card p-4 text-sm text-ink-secondary">Nothing is scheduled for YouTube in the next {range} days.</p>
      ) : (
        days.map((day) => {
          const list = byDay.get(day) ?? [];
          return (
            <section key={day}>
              <p className="mb-1.5 flex items-center gap-2 text-sm font-medium text-foreground">
                <CalendarClock className="size-4 text-primary" aria-hidden />
                {dayLabel(day)}
                <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">{list.length} episode{list.length === 1 ? "" : "s"}</span>
              </p>
              <ul className="divide-y divide-border rounded-xl border border-border bg-card">
                {list.map((item) => <Row key={item.id} item={item} dated />)}
              </ul>
            </section>
          );
        })
      )}
      <p className="text-xs text-muted-foreground">
        Edit or add episodes in <Link href="/dashboard" className="font-medium text-primary hover:underline">Publish</Link>. The full list, including undated drafts, is also under <Link href="/dashboard/channel" className="font-medium text-primary hover:underline">My Channel</Link>.
      </p>
    </div>
  );
}
