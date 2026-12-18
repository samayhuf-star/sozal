"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Activity, PlugZap, RefreshCw, RotateCcw, Sparkles, X } from "lucide-react";

import { checkConnectionsNow, dismissDeadLetter, retryJob, runStatsSyncNow, seedDemoActivity } from "@/actions/jobs";
import { EmptyState } from "@/components/empty-state";
import { timeAgo } from "@/components/notification-item";
import { Button } from "@/components/ui/button";
import { runAction } from "@/lib/action-toast";

export type JobRow = {
  id: string;
  name: string;
  rawName: string;
  brand: string;
  status: "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED" | "DEAD";
  attempts: number;
  maxAttempts: number;
  nextRunAt: string | null;
  lastError: string | null;
  durationMs: number | null;
  createdAt: string;
  dismissed: boolean;
  retryable: boolean;
  canDismiss: boolean;
};

export type ActivityRow = { id: string; at: string; text: string; brand: string | null; tone: "success" | "error" | "warning" | "info"; href?: string };

const TABS = [
  { key: "all", label: "All" },
  { key: "running", label: "Running" },
  { key: "failed", label: "Failed" },
  { key: "dead", label: "Dead-letter" },
] as const;

const PILL: Record<JobRow["status"], string> = {
  QUEUED: "bg-secondary text-muted-foreground",
  RUNNING: "bg-brand-50 text-brand-700 ring-1 ring-brand-300 ring-inset",
  SUCCEEDED: "bg-success-soft text-success-ink ring-1 ring-success-border ring-inset",
  FAILED: "bg-warning-soft text-warning-ink ring-1 ring-warning-border ring-inset",
  DEAD: "bg-danger-soft text-danger-ink ring-1 ring-danger-border ring-inset",
};
const STATUS_LABEL: Record<JobRow["status"], string> = { QUEUED: "Queued", RUNNING: "Running", SUCCEEDED: "Succeeded", FAILED: "Failed · retrying", DEAD: "Dead-letter" };
const DOT: Record<ActivityRow["tone"], string> = { success: "bg-success", error: "bg-destructive", warning: "bg-warning", info: "bg-muted-foreground" };

function duration(ms: number | null) {
  if (ms === null) return "Not finished";
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.round(ms / 60_000)} min`;
}

function nextRetry(row: JobRow) {
  if (row.status === "FAILED" && row.nextRunAt) {
    const mins = Math.max(0, Math.round((Date.parse(row.nextRunAt) - Date.now()) / 60_000));
    return mins === 0 ? "Retrying now" : `Retry in ${mins} min`;
  }
  if (row.status === "DEAD") return "No more retries";
  if (row.status === "QUEUED") return "Runs within a minute";
  if (row.status === "RUNNING") return "Running now";
  return "Done";
}

export function JobsPanel({
  tab,
  counts,
  rows,
  activity,
  canRun,
  demoSeed,
}: {
  tab: string;
  counts: Record<"all" | "running" | "failed" | "dead", number>;
  rows: JobRow[];
  activity: ActivityRow[];
  canRun: boolean;
  demoSeed: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function run<R extends { ok: boolean; message?: string }>(action: () => Promise<R>, loading: string, success: string) {
    startTransition(async () => {
      await runAction(action, { loading, success: (result) => (result as { message?: string })?.message ?? success });
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {canRun || demoSeed ? (
        <div className="flex flex-wrap gap-2">
          {canRun ? (
            <>
              <Button variant="outline" size="sm" disabled={pending} onClick={() => run(runStatsSyncNow, "Syncing stats…", "Stats synced")}>
                <RefreshCw className="size-3.5" /> Run stats sync now
              </Button>
              <Button variant="outline" size="sm" disabled={pending} onClick={() => run(checkConnectionsNow, "Checking connections with Post for Me…", "Connections checked")}>
                <PlugZap className="size-3.5" /> Check connections now
              </Button>
            </>
          ) : null}
          {demoSeed ? (
            <Button variant="ghost" size="sm" disabled={pending} onClick={() => run(seedDemoActivity, "Adding demo data…", "Demo data added")}>
              <Sparkles className="size-3.5" /> Seed demo notifications &amp; jobs
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="flex gap-1 overflow-x-auto rounded-full bg-secondary p-1 text-sm" role="tablist">
        {TABS.map((item) => (
          <Link
            key={item.key}
            role="tab"
            aria-selected={tab === item.key}
            href={item.key === "all" ? "/dashboard/settings/jobs" : `/dashboard/settings/jobs?tab=${item.key}`}
            className={`shrink-0 rounded-full px-3 py-1 whitespace-nowrap ${tab === item.key ? "bg-card font-medium text-foreground shadow-[0_1px_2px_rgba(10,37,64,0.08)]" : "text-muted-foreground hover:text-foreground"}`}
          >
            {item.label}
            <span className="ml-1 text-[12px] text-muted-foreground">{counts[item.key]}</span>
          </Link>
        ))}
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={Activity}
          compact
          title={tab === "all" ? "No background jobs yet" : tab === "dead" ? "No dead-lettered jobs" : tab === "failed" ? "No failed jobs" : "Nothing running right now"}
          description={
            tab === "all"
              ? "Jobs appear here when Sozal publishes scheduled posts, checks results, syncs stats or checks connections."
              : "Good news: nothing needs your attention here."
          }
        />
      ) : (
        <>
          {/* Cards on mobile */}
          <ul className="space-y-3 md:hidden">
            {rows.map((row) => (
              <li key={row.id} className="rounded-xl bg-card p-4 border border-border shadow-card">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{row.name}</p>
                    <p className="text-[12px] text-muted-foreground">{row.brand} · {timeAgo(row.createdAt)}</p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${PILL[row.status]}`}>{STATUS_LABEL[row.status]}</span>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-[12px]">
                  <dt className="text-muted-foreground">Attempts</dt>
                  <dd>{row.attempts}/{row.maxAttempts}</dd>
                  <dt className="text-muted-foreground">Next retry</dt>
                  <dd>{nextRetry(row)}</dd>
                  <dt className="text-muted-foreground">Duration</dt>
                  <dd>{duration(row.durationMs)}</dd>
                </dl>
                {row.lastError ? <p className="mt-2 rounded-lg bg-secondary px-2.5 py-1.5 text-[12px] break-words text-muted-foreground">{row.lastError}</p> : null}
                <RowActions row={row} pending={pending} run={run} />
              </li>
            ))}
          </ul>
          {/* Table on md+ */}
          <div className="hidden overflow-x-auto rounded-xl border border-border bg-card shadow-card md:block">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted text-xs text-muted-foreground">
                <tr>
                  {["Job", "Brand", "Status", "Attempts", "Next retry", "Last error", "Duration", ""].map((head) => (
                    <th key={head} className="px-3 py-2.5 font-medium whitespace-nowrap">{head}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-divider">
                {rows.map((row) => (
                  <tr key={row.id} className="align-top">
                    <td className="px-3 py-2.5">
                      <p className="font-medium">{row.name}</p>
                      <p className="text-[12px] text-muted-foreground">{timeAgo(row.createdAt)}</p>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">{row.brand}</td>
                    <td className="px-3 py-2.5"><span className={`rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${PILL[row.status]}`}>{STATUS_LABEL[row.status]}</span></td>
                    <td className="px-3 py-2.5 tabular-nums">{row.attempts}/{row.maxAttempts}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">{nextRetry(row)}</td>
                    <td className="max-w-xs px-3 py-2.5 text-[12px] break-words text-muted-foreground">{row.lastError ?? "No errors"}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">{duration(row.durationMs)}</td>
                    <td className="px-3 py-2.5"><RowActions row={row} pending={pending} run={run} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <section className="space-y-3">
        <h2 className="text-sm font-medium">Recent activity</h2>
        {activity.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground">No activity yet. Publishing, syncs and connection checks will be listed here.</p>
        ) : (
          <ul className="divide-y divide-divider rounded-xl border border-border bg-card shadow-card">
            {activity.map((item) => (
              <li key={item.id} className="flex items-start gap-3 px-4 py-2.5 text-[13px]">
                <span className={`mt-1.5 size-2 shrink-0 rounded-full ${DOT[item.tone]}`} />
                <div className="min-w-0 flex-1">
                  {item.href ? <Link href={item.href} className="hover:underline">{item.text}</Link> : <span>{item.text}</span>}
                  <p className="text-[11px] text-muted-foreground">{timeAgo(item.at)}{item.brand ? ` · ${item.brand}` : ""}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function RowActions({
  row,
  pending,
  run,
}: {
  row: JobRow;
  pending: boolean;
  run: <R extends { ok: boolean; message?: string }>(action: () => Promise<R>, loading: string, success: string) => void;
}) {
  const showRetry = row.retryable && (row.status === "FAILED" || row.status === "DEAD");
  if (!showRetry && !row.canDismiss) return null;
  return (
    <div className="mt-3 flex flex-wrap justify-end gap-2 md:mt-0 md:flex-nowrap">
      {showRetry ? (
        <Button size="xs" variant="outline" disabled={pending} onClick={() => run(() => retryJob(row.id), `Retrying ${row.name}…`, "Job retried")}>
          <RotateCcw /> Retry
        </Button>
      ) : null}
      {row.canDismiss ? (
        <Button size="xs" variant="ghost" disabled={pending} onClick={() => run(() => dismissDeadLetter(row.id), "Dismissing…", "Dismissed")}>
          <X /> Dismiss
        </Button>
      ) : null}
    </div>
  );
}
