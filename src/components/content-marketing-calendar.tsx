"use client";

import { CalendarDays, ExternalLink, Loader2, RefreshCw, Search } from "lucide-react";
import { useMemo, useState } from "react";

import type { CmItem, CmResult } from "@/lib/content-marketing/schedule";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const PLATFORM_STYLE: Record<string, string> = {
  Reddit: "border-orange-300 bg-orange-50 text-orange-800",
  "Facebook Groups": "border-blue-300 bg-blue-50 text-blue-800",
  Quora: "border-red-300 bg-red-50 text-red-800",
  LinkedIn: "border-sky-300 bg-sky-50 text-sky-800",
};
const platformStyle = (platform: string) => PLATFORM_STYLE[platform] ?? "border-border bg-secondary text-ink-secondary";

function longDate(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
}

function itemTime(iso: string | null) {
  if (!iso) return "time not set";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "time not set" : date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Dhaka" }) + " BDT";
}

function Entry({ item }: { item: CmItem }) {
  return (
    <li className="space-y-1.5 px-3 py-3 sm:px-4">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={"inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium " + platformStyle(item.platform)}>{item.platform}</span>
        {item.targetApp ? <span className="rounded-md border border-border bg-secondary/60 px-1.5 py-0.5 text-[11px] font-medium text-foreground">{item.targetApp}</span> : null}
        <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">{item.status}</span>
        <span className="text-[11px] text-muted-foreground">{itemTime(item.scheduledAt)}</span>
      </div>
      <p className="break-words text-sm font-semibold text-foreground">{item.questionTitle}</p>
      <p className="text-xs text-ink-secondary">Community rules check: {item.ruleCheck} · Link in answer: {item.includeLink ? "yes" : "no"}</p>
      {item.threadUrl ? (
        <a href={item.threadUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
          Open thread <ExternalLink className="size-3" aria-hidden />
        </a>
      ) : null}
    </li>
  );
}

export function ContentMarketingCalendar({ initial }: { initial: CmResult }) {
  const [result, setResult] = useState<CmResult>(initial);
  const [busy, setBusy] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [platform, setPlatform] = useState("");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);

  async function refresh() {
    setBusy(true);
    setRefreshError(null);
    try {
      const response = await fetch("/api/content-marketing/schedule?refresh=1", { cache: "no-store" });
      if (!response.ok) throw new Error("Refresh failed (HTTP " + response.status + ").");
      setResult((await response.json()) as CmResult);
    } catch (error) {
      setRefreshError(error instanceof Error ? error.message : "Refresh failed.");
    } finally {
      setBusy(false);
    }
  }

  const plan = result.ok ? result.plan : null;
  const view = useMemo(() => {
    if (!plan) return null;
    const needle = query.trim().toLowerCase();
    const filtering = Boolean(platform || needle);
    const days = plan.days.map((day) => {
      const items = day.items.filter((item) => (!platform || item.platform === platform) && (!needle || (item.questionTitle + " " + item.targetApp + " " + item.platform).toLowerCase().includes(needle)));
      return { ...day, items, count: filtering ? items.length : day.dailyCount };
    });
    const total = days.reduce((sum, day) => sum + day.count, 0);
    const active = days.filter((day) => day.count > 0);
    const max = active.reduce((best, day) => Math.max(best, day.count), 0);
    return { days, total, active, max, filtering };
  }, [plan, platform, query]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Content Marketing Schedule</h1>
          <p className="mt-1 text-sm text-ink-secondary">Next 30 days of automated Q&amp;A answers on Reddit, Facebook Groups, Quora and LinkedIn. Days and times are Asia/Dhaka (BDT).</p>
        </div>
        <div className="flex items-center gap-2">
          <a href={result.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-ink-secondary hover:bg-secondary">
            Open source <ExternalLink className="size-3" aria-hidden />
          </a>
          <button type="button" onClick={() => void refresh()} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-60">
            {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <RefreshCw className="size-3.5" aria-hidden />} Refresh from source
          </button>
        </div>
      </header>

      {refreshError ? <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-ink">{refreshError}</p> : null}

      {!result.ok || !plan || !view ? (
        <div role="alert" className="rounded-xl border border-danger-border bg-danger-soft p-5 text-sm text-danger-ink">
          <p className="font-semibold">Couldn&apos;t load the Content Marketing schedule.</p>
          <p className="mt-1">{result.ok ? "No data." : result.error}</p>
          <p className="mt-1 text-xs">Source: {result.feedUrl}. Press &quot;Refresh from source&quot; to try again.</p>
        </div>
      ) : (
        <>
          {result.warning ? <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">{result.warning}</p> : null}
          <div className="rounded-xl border border-border bg-card p-4 text-sm leading-6 text-ink-secondary">
            <p>
              <strong className={plan.globalStatus.toLowerCase() === "paused" ? "text-amber-700" : "text-foreground"}>Automation: {plan.globalStatus}.</strong>{" "}
              {plan.pausedReason ? plan.pausedReason + ". " : ""}
              {plan.policy.answersPerDay ? "Planned " + plan.policy.answersPerDay + " answers per day. " : ""}
              {plan.policy.ruleCheckFirst ? "Community rules are checked first. " : ""}
              {plan.policy.noLinksInBody ? "No links in answers by default. " : ""}
              {plan.policy.approvalRequired ? "Approval required before posting." : ""}
            </p>
          </div>

          <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ["Queued answers (30 days)", String(view.total), view.total === 0 ? "no discovered questions yet" : "scheduled to post"],
              ["Days with answers", String(view.active.length), "of " + plan.days.length + " days"],
              ["Busiest day", view.max ? view.max + (view.max === 1 ? " answer" : " answers") : "–", view.active.length ? "avg " + (view.total / view.active.length).toFixed(1) + " per active day" : "nothing queued"],
              ["Planned per day", plan.policy.answersPerDay || "–", "capacity once questions are found"],
            ].map(([label, value, hint]) => (
              <div key={label} className="rounded-xl border border-border bg-card p-3">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="mt-0.5 text-2xl font-semibold text-foreground">{value}</p>
                <p className="text-xs text-ink-secondary">{hint}</p>
              </div>
            ))}
          </section>

          <div className="flex flex-wrap gap-1.5" aria-label="Answers by platform">
            {plan.byPlatform.map((entry) => (
              <span key={entry.platform} className={"rounded-full border px-2.5 py-0.5 text-xs font-medium " + platformStyle(entry.platform)}>{entry.platform}: {entry.count}</span>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <label className="relative min-w-[200px] flex-1">
              <span className="sr-only">Search</span>
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden />
              <input value={query} onChange={(event) => setQuery(event.target.value)} type="search" placeholder="Search question, app or platform" className="w-full rounded-lg border border-border bg-card py-2 pl-8 pr-3 text-sm" />
            </label>
            <select aria-label="Platform" value={platform} onChange={(event) => setPlatform(event.target.value)} className="rounded-lg border border-border bg-card px-3 py-2 text-sm">
              <option value="">All platforms</option>
              {plan.platforms.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </div>

          <section aria-label="30 day calendar" className="rounded-xl border border-border bg-card p-2 sm:p-3">
            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-muted-foreground">
              {WEEKDAYS.map((day) => <div key={day}>{day}</div>)}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1">
              {Array.from({ length: view.days[0]?.weekday ?? 0 }).map((_, index) => <div key={"pad" + index} />)}
              {view.days.map((day) => {
                const isSelected = selected === day.date;
                const platformsOfDay = [...new Set(day.items.map((item) => item.platform))];
                return (
                  <button
                    key={day.date}
                    type="button"
                    onClick={() => setSelected(isSelected ? null : day.date)}
                    aria-pressed={isSelected}
                    aria-label={longDate(day.date) + ": " + day.count + " answers queued"}
                    className={"flex min-h-[58px] flex-col items-center justify-between rounded-lg border p-1 text-xs transition-colors sm:min-h-[72px] sm:items-start sm:p-1.5 " + (isSelected ? "border-primary bg-primary/10" : day.count > 0 ? "border-border bg-secondary/40 hover:bg-secondary" : "border-transparent text-muted-foreground hover:bg-secondary/40")}
                  >
                    <span className="font-medium">{Number(day.date.slice(8, 10))}</span>
                    {day.count > 0 ? (
                      <>
                        <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground">{day.count} {day.count === 1 ? "answer" : "answers"}</span>
                        <span className="hidden max-w-full truncate text-[10px] text-ink-secondary sm:block">{platformsOfDay.join(", ")}</span>
                      </>
                    ) : day.plannedMax ? (
                      <span className="text-[10px] text-muted-foreground">0 · plan {day.plannedMin}–{day.plannedMax}</span>
                    ) : (
                      <span className="text-[10px] text-muted-foreground">0</span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="space-y-4">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <CalendarDays className="size-4 text-primary" aria-hidden />
              {selected ? longDate(selected) : "Queued answers by day"}
              {selected ? <button type="button" onClick={() => setSelected(null)} className="ml-2 text-xs font-medium text-primary hover:underline">Show all days</button> : null}
            </h2>
            {view.days.filter((day) => day.items.length > 0 && (!selected || day.date === selected)).map((day) => (
              <div key={day.date}>
                <p className="mb-1.5 flex items-center gap-2 text-sm font-medium text-foreground">
                  {longDate(day.date)}
                  <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">{day.items.length} {day.items.length === 1 ? "answer" : "answers"}</span>
                </p>
                <ul className="divide-y divide-border rounded-xl border border-border bg-card">
                  {day.items.map((item) => <Entry key={item.id} item={item} />)}
                </ul>
              </div>
            ))}
            {view.days.every((day) => day.items.length === 0) ? (
              <p className="rounded-xl border border-border bg-card p-4 text-sm leading-6 text-ink-secondary">
                {plan.totalQueued === 0
                  ? "No answers are queued yet. The schedule fills in once real questions are discovered and approved. " + (plan.days[0]?.queueStatus ? "Status: " + plan.days[0].queueStatus + "." : "")
                  : "No queued answers match these filters."}
              </p>
            ) : null}
            {selected && view.days.find((day) => day.date === selected)?.items.length === 0 ? (() => {
              const day = view.days.find((entry) => entry.date === selected);
              return <p className="rounded-xl border border-border bg-card p-4 text-sm text-ink-secondary">Nothing queued on this day{day?.plannedMax ? " (planned capacity " + day.plannedMin + "–" + day.plannedMax + " answers)" : ""}.</p>;
            })() : null}
          </section>

          <p className="text-xs text-muted-foreground">Synced {new Date(result.fetchedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" })} BDT from home.esamay.live (read-only, cached 5 minutes).</p>
        </>
      )}
    </div>
  );
}
