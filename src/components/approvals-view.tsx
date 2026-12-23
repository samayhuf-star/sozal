"use client";

import { Check, ExternalLink, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import type { ApprovalItem } from "@/lib/youtube/approval-items";

type Day = { day: string; items: ApprovalItem[] };

function dayLabel(day: string) {
  const date = new Date(day + "T12:00:00Z");
  return date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
}

function timeLabel(iso: string | null, timeZone: string) {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone });
}

export function ApprovalsView({ days, failed, timeZone, windowDays }: { days: Day[]; failed: boolean; timeZone: string; windowDays: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState<string | null>(null);
  const all = days.flatMap((d) => d.items);

  const run = async (action: "approve" | "remove", keys: string[]) => {
    if (keys.length === 0) return;
    setBusy(new Set(keys));
    setMessage(null);
    try {
      const response = await fetch("/api/youtube-schedule/decisions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, keys: keys.slice(0, 200) }) });
      const data = (await response.json().catch(() => null)) as { results?: Array<{ ok: boolean; error?: string }>; error?: { message?: string } } | null;
      const results = data?.results ?? [];
      const failedCount = results.filter((r) => !r.ok).length;
      if (!response.ok && results.length === 0) setMessage(data?.error?.message ?? "Could not save. Try again.");
      else setMessage(failedCount === 0 ? `${action === "approve" ? "Approved" : "Removed"} ${results.length}.` : `${results.length - failedCount} done, ${failedCount} failed: ${results.find((r) => !r.ok)?.error ?? "unknown error"}`);
    } catch {
      setMessage("Network error. Nothing was changed.");
    }
    setBusy(new Set());
    startTransition(() => router.refresh());
  };

  const confirmRemove = (item: ApprovalItem) => {
    if (window.confirm(`Remove "${item.title}" from the schedule? It will not be sent.`)) void run("remove", [item.key]);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Approve next {windowDays} days</h1>
          <p className="text-sm text-ink-secondary">{all.length === 0 ? "Nothing is waiting." : `${all.length} video${all.length === 1 ? "" : "s"} due in the next ${windowDays} days and not approved. Unapproved videos are never sent.`} Times in {timeZone}.</p>
        </div>
        {all.length > 0 ? (
          <button type="button" disabled={pending || busy.size > 0} onClick={() => run("approve", all.map((i) => i.key))} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-50">
            <Check className="size-4" aria-hidden />Approve all shown ({all.length})
          </button>
        ) : null}
      </div>
      {message ? <p role="status" className="rounded-lg border border-border bg-card p-3 text-sm text-foreground">{message}</p> : null}
      {failed ? <p role="alert" className="rounded-xl border border-danger-border bg-danger-soft p-3 text-sm text-danger-ink">Could not load the schedule. Refresh to try again.</p> : null}
      {days.map((group) => (
        <section key={group.day} aria-labelledby={"day-" + group.day} className="space-y-2">
          <h2 id={"day-" + group.day} className="text-sm font-semibold text-foreground">{dayLabel(group.day)}</h2>
          <ul className="space-y-2">
            {group.items.map((item) => (
              <li key={item.key} className="flex flex-wrap items-start gap-3 rounded-xl border border-border bg-card p-3 shadow-sm">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {item.thumbnailUrl ? <img src={item.thumbnailUrl} alt="" className="aspect-video w-36 rounded-md bg-secondary object-cover" /> : <div className="grid aspect-video w-36 place-items-center rounded-md bg-secondary text-xs text-muted-foreground">No thumbnail</div>}
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="line-clamp-2 font-medium text-foreground">{item.title}</p>
                  <p className="text-xs text-ink-secondary">{timeLabel(item.publishAt, timeZone)}{item.course ? ` · ${item.course}${item.episodeLabel ? " · " + item.episodeLabel : ""}` : ""}{item.brand ? ` · ${item.brand}` : ""}{item.accounts.length ? ` · ${item.accounts.join(", ")}` : ""}</p>
                  <p className="text-xs"><span className={`rounded-full border px-2 py-0.5 font-medium ${item.score >= 80 ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-700"}`}>Score {item.score}</span>{item.videoUrl ? <a href={item.videoUrl} target="_blank" rel="noreferrer" className="ml-3 inline-flex items-center gap-1 font-medium text-primary hover:underline">Preview <ExternalLink className="size-3" aria-hidden /></a> : null}</p>
                  {item.description ? <details className="text-xs text-ink-secondary"><summary className="cursor-pointer">Description</summary><p className="mt-1 whitespace-pre-wrap">{item.description}</p></details> : null}
                </div>
                <div className="flex gap-2">
                  <button type="button" disabled={busy.has(item.key) || pending} onClick={() => run("approve", [item.key])} className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-50"><Check className="size-3.5" aria-hidden />Approve</button>
                  <button type="button" disabled={busy.has(item.key) || pending} onClick={() => confirmRemove(item)} className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-secondary disabled:opacity-50"><Trash2 className="size-3.5" aria-hidden />Remove</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
