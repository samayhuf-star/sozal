"use client";

import { CalendarDays, ExternalLink, Loader2, RefreshCw, Search } from "lucide-react";
import { useMemo, useState } from "react";

import type { CmItem, CmResult } from "@/lib/content-marketing/schedule";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const GROUP_STYLE: Record<string, string> = {
  Reddit: "border-orange-300 bg-orange-50 text-orange-800",
  AlternativeTo: "border-sky-300 bg-sky-50 text-sky-800",
  "Indie Hackers": "border-indigo-300 bg-indigo-50 text-indigo-800",
  Blog: "border-emerald-300 bg-emerald-50 text-emerald-800",
  "Product Hunt": "border-rose-300 bg-rose-50 text-rose-800",
};
const groupStyle = (group: string) => GROUP_STYLE[group] ?? "border-border bg-secondary text-ink-secondary";

function longDate(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
}

function shortDay(date: string) {
  return Number(date.slice(8, 10));
}

function PlatformPill({ item }: { item: CmItem }) {
  return <span className={"inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium " + groupStyle(item.group)}>{item.platform}</span>;
}

function StatusPill({ item }: { item: CmItem }) {
  const review = item.status === "Needs Review";
  return <span className={"rounded-full border px-2 py-0.5 text-[11px] font-medium " + (review ? "border-amber-300 bg-amber-50 text-amber-800" : "border-primary/30 bg-primary/10 text-primary")}>{item.status}</span>;
}

function Entry({ item }: { item: CmItem }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="space-y-1.5 px-3 py-3 sm:px-4">
      <div className="flex flex-wrap items-center gap-1.5">
        <PlatformPill item={item} />
        <span className="rounded-md border border-border bg-secondary/60 px-1.5 py-0.5 text-[11px] font-medium text-foreground">{item.appName}</span>
        <StatusPill item={item} />
        {item.dateSource === "projected" ? <span className="text-[11px] text-muted-foreground">projected date</span> : null}
        {item.dateSource === "feed" ? <span className="text-[11px] text-muted-foreground">date from feed</span> : null}
      </div>
      <p className="break-words text-sm font-semibold text-foreground">{item.title}</p>
      {item.kind ? <p className="text-xs text-muted-foreground">{item.kind}</p> : null}
      {item.readiness ? <p className="text-xs text-ink-secondary">Channel: {item.readiness}</p> : null}
      {item.holdReason ? <p className="text-xs text-amber-700">On hold: {item.holdReason}</p> : null}
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} className="text-xs font-medium text-primary hover:underline">
        {open ? "Hide post and reply" : "Show post and first reply"}
      </button>
      {open ? (
        <div className="space-y-2 rounded-lg border border-border bg-secondary/40 p-3 text-xs leading-5 text-ink-secondary">
          <div>
            <p className="font-medium text-foreground">Question / post</p>
            <p className="whitespace-pre-line break-words">{item.body || "No body stored."}</p>
          </div>
          {item.firstComment ? (
            <div>
              <p className="font-medium text-foreground">First reply / answer</p>
              <p className="whitespace-pre-line break-words">{item.firstComment}</p>
            </div>
          ) : null}
          {item.notes ? <p><span className="font-medium text-foreground">Notes:</span> {item.notes}</p> : null}
          {item.destinationUrl ? (
            <a href={item.destinationUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
              Destination <ExternalLink className="size-3" aria-hidden />
            </a>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

export function ContentMarketingCalendar({ initial }: { initial: CmResult }) {
  const [result, setResult] = useState<CmResult>(initial);
  const [busy, setBusy] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [platform, setPlatform] = useState("");
  const [app, setApp] = useState("");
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
  const matches = (item: CmItem) => {
    if (platform && item.platform !== platform) return false;
    if (app && item.appId !== app) return false;
    const needle = query.trim().toLowerCase();
    if (needle && !(item.title + " " + item.body + " " + item.appName + " " + item.platform + " " + item.notes).toLowerCase().includes(needle)) return false;
    return true;
  };

  const view = useMemo(() => {
    if (!plan) return null;
    const days = plan.days.map((day) => ({ ...day, items: day.items.filter(matches) }));
    const total = days.reduce((sum, day) => sum + day.items.length, 0);
    const active = days.filter((day) => day.items.length > 0);
    const max = active.reduce((best, day) => Math.max(best, day.items.length), 0);
    const byGroup = new Map<string, number>();
    for (const day of days) for (const item of day.items) byGroup.set(item.group, (byGroup.get(item.group) ?? 0) + 1);
    return { days, total, active, max, byGroup, unscheduled: plan.unscheduled.filter(matches) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, platform, app, query]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Content Marketing Schedule</h1>
          <p className="mt-1 text-sm text-ink-secondary">Next 30 days of Q&amp;A, forum and listing posts from the Content Marketing plan. Dates are Asia/Dhaka (BDT).</p>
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
          <p className="mt-1 text-xs">Source: {result.sourceUrl}. Press &quot;Refresh from source&quot; to try again.</p>
        </div>
      ) : (
        <>
          {result.warning ? <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">{result.warning}</p> : null}
          <div className="rounded-xl border border-border bg-card p-4 text-sm leading-6 text-ink-secondary">
            <p>
              <strong className={plan.scheduler.paused ? "text-amber-700" : "text-foreground"}>Scheduler {plan.scheduler.paused ? "paused" : "active"}.</strong>{" "}
              {plan.scheduler.paused ? "Nothing is posted until it is approved on the Content Marketing page; dates below are projected from the posting plan. " : ""}
              {plan.scheduler.reason ? plan.scheduler.reason + ". " : ""}
              Limit: {plan.scheduler.maxPerDayPerCommunity} post per day per community
              {plan.scheduler.activeHours ? ", active hours " + plan.scheduler.activeHours : ""}.
            </p>
            {plan.postingPlan ? <p className="mt-1 text-xs text-muted-foreground">Plan: {plan.postingPlan}</p> : null}
          </div>

          <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ["Scheduled (30 days)", String(view.total), "of " + plan.totalDrafts + " drafts"],
              ["Days with posts", String(view.active.length), "of 30 days"],
              ["Busiest day", view.max ? view.max + " posts" : "–", view.active.length ? "avg " + (view.total / view.active.length).toFixed(1) + " per active day" : "no posts"],
              ["On hold / undated", String(view.unscheduled.length), "not on the calendar"],
            ].map(([label, value, hint]) => (
              <div key={label} className="rounded-xl border border-border bg-card p-3">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="mt-0.5 text-2xl font-semibold text-foreground">{value}</p>
                <p className="text-xs text-ink-secondary">{hint}</p>
              </div>
            ))}
          </section>

          <div className="flex flex-wrap gap-1.5">
            {[...view.byGroup.entries()].map(([group, count]) => (
              <span key={group} className={"rounded-full border px-2.5 py-0.5 text-xs font-medium " + groupStyle(group)}>{group}: {count}</span>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <label className="relative min-w-[200px] flex-1">
              <span className="sr-only">Search</span>
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden />
              <input value={query} onChange={(event) => setQuery(event.target.value)} type="search" placeholder="Search title, text, app, platform" className="w-full rounded-lg border border-border bg-card py-2 pl-8 pr-3 text-sm" />
            </label>
            <select aria-label="Platform" value={platform} onChange={(event) => setPlatform(event.target.value)} className="rounded-lg border border-border bg-card px-3 py-2 text-sm">
              <option value="">All platforms</option>
              {plan.platforms.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
            <select aria-label="App" value={app} onChange={(event) => setApp(event.target.value)} className="rounded-lg border border-border bg-card px-3 py-2 text-sm">
              <option value="">All apps</option>
              {plan.apps.map((entry) => <option key={entry.id} value={entry.id}>{entry.short}</option>)}
              <option value="portfolio">Portfolio</option>
            </select>
          </div>

          <section aria-label="30 day calendar" className="rounded-xl border border-border bg-card p-2 sm:p-3">
            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-muted-foreground">
              {WEEKDAYS.map((day) => <div key={day}>{day}</div>)}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1">
              {Array.from({ length: view.days[0].weekday }).map((_, index) => <div key={"pad" + index} />)}
              {view.days.map((day) => {
                const count = day.items.length;
                const isSelected = selected === day.date;
                const groups = [...new Set(day.items.map((item) => item.group))];
                return (
                  <button
                    key={day.date}
                    type="button"
                    onClick={() => setSelected(isSelected ? null : day.date)}
                    aria-pressed={isSelected}
                    aria-label={longDate(day.date) + ": " + count + " scheduled"}
                    className={"flex min-h-[58px] flex-col items-center justify-between rounded-lg border p-1 text-xs transition-colors sm:min-h-[72px] sm:items-start sm:p-1.5 " + (isSelected ? "border-primary bg-primary/10" : count > 0 ? "border-border bg-secondary/40 hover:bg-secondary" : "border-transparent text-muted-foreground hover:bg-secondary/40")}
                  >
                    <span className="font-medium">{day.date === view.days[0].date ? "Today" : shortDay(day.date)}</span>
                    {count > 0 ? (
                      <>
                        <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground">{count} post{count === 1 ? "" : "s"}</span>
                        <span className="hidden max-w-full truncate text-[10px] text-ink-secondary sm:block">{groups.join(", ")}</span>
                      </>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="space-y-4">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <CalendarDays className="size-4 text-primary" aria-hidden />
              {selected ? longDate(selected) : "All scheduled days"}
              {selected ? <button type="button" onClick={() => setSelected(null)} className="ml-2 text-xs font-medium text-primary hover:underline">Show all days</button> : null}
            </h2>
            {view.days.filter((day) => day.items.length > 0 && (!selected || day.date === selected)).map((day) => (
              <div key={day.date}>
                <p className="mb-1.5 flex items-center gap-2 text-sm font-medium text-foreground">
                  {longDate(day.date)}
                  <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">{day.items.length} post{day.items.length === 1 ? "" : "s"}</span>
                </p>
                <ul className="divide-y divide-border rounded-xl border border-border bg-card">
                  {day.items.map((item) => <Entry key={item.id} item={item} />)}
                </ul>
              </div>
            ))}
            {view.total === 0 ? <p className="rounded-xl border border-border bg-card p-4 text-sm text-ink-secondary">No posts match these filters in the next 30 days.</p> : null}
            {selected && view.days.find((day) => day.date === selected)?.items.length === 0 ? <p className="rounded-xl border border-border bg-card p-4 text-sm text-ink-secondary">Nothing scheduled on this day.</p> : null}
          </section>

          {view.unscheduled.length > 0 && !selected ? (
            <section>
              <h2 className="mb-1.5 text-sm font-semibold text-foreground">On hold / not on the calendar ({view.unscheduled.length})</h2>
              <ul className="divide-y divide-border rounded-xl border border-border bg-card">
                {view.unscheduled.map((item) => <Entry key={item.id} item={item} />)}
              </ul>
            </section>
          ) : null}

          <p className="text-xs text-muted-foreground">Synced {new Date(result.fetchedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" })} BDT from home.esamay.live (read-only, cached 5 minutes).</p>
        </>
      )}
    </div>
  );
}
