"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, ChevronDown, Info, X, XCircle } from "lucide-react";

import { dismissAlert } from "@/actions/notifications";
import { dismissAllFailedPosts } from "@/actions/failed-posts";
import { FailedPostsReview, OPEN_FAILED_REVIEW_EVENT } from "@/components/failed-posts-review";
import { useRouter } from "next/navigation";
import type { DashboardAlert } from "@/lib/alerts";

const STORAGE_KEY = "sozal:dismissed-alerts";
const STYLES = {
  error: { box: "border-danger-border bg-danger-soft text-danger-ink", icon: XCircle, iconClass: "text-destructive" },
  warning: { box: "border-warning-border bg-warning-soft text-warning-ink", icon: AlertTriangle, iconClass: "text-warning" },
  info: { box: "border-border bg-card text-foreground", icon: Info, iconClass: "text-muted-foreground" },
} as const;

/** Persistent alerts above dashboard content. Shows 2, then "N more". Every alert can be dismissed; it is remembered for the user and returns only if the alert changes. */
export function AlertBanners({ alerts }: { alerts: DashboardAlert[] }) {
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  useEffect(() => {
    try {
      const stored = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "[]") as string[];
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read session storage once after mount
      if (Array.isArray(stored)) setDismissed(stored);
    } catch {
      /* ignore */
    }
  }, []);

  const visible = alerts.filter((alert) => !dismissed.includes(alert.id));
  const hasFailed = alerts.some((alert) => alert.id.startsWith("failed:"));
  if (visible.length === 0 && !hasFailed) return null;
  const shown = expanded ? visible : visible.slice(0, 2);
  const hiddenCount = visible.length - shown.length;

  function dismiss(id: string) {
    const next = [...dismissed, id];
    setDismissed(next);
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
    // The failed-posts × only hides the banner for this browser session; "Dismiss all" is the persistent dismiss.
    if (!id.startsWith("failed:")) void dismissAlert(id);
  }

  async function dismissAllFailures() {
    setBusy(true);
    try {
      await dismissAllFailedPosts();
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    {visible.length > 0 ? (
    <div className="mb-5 space-y-2" aria-live="polite">
      {shown.map((alert) => {
        const style = STYLES[alert.level];
        const Icon = style.icon;
        return (
          <div key={alert.id} role={alert.level === "error" ? "alert" : "status"} className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-[13px] ${style.box}`}>
            <Icon className={`mt-0.5 size-4 shrink-0 ${style.iconClass}`} strokeWidth={1.75} />
            <p className="min-w-0 flex-1 leading-5">{alert.message}</p>
            {alert.actionUrl && alert.id.startsWith("failed:") ? (
              <button
                type="button"
                onClick={() => window.dispatchEvent(new Event(OPEN_FAILED_REVIEW_EVENT))}
                className="shrink-0 rounded-md border border-border bg-card px-2.5 py-0.5 text-[12px] leading-5 font-medium text-foreground hover:border-border-strong"
              >
                {alert.actionLabel ?? "Review"}
              </button>
            ) : alert.actionUrl ? (
              <Link href={alert.actionUrl} className="shrink-0 rounded-md border border-border bg-card px-2.5 py-0.5 text-[12px] leading-5 font-medium text-foreground hover:border-border-strong">
                {alert.actionLabel ?? "Open"}
              </Link>
            ) : null}
            {alert.dismissPersists ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void dismissAllFailures()}
                  title="Dismiss all failed posts in this banner. They stay dismissed until a post fails again."
                  className="shrink-0 rounded-md border border-border bg-card px-2.5 py-0.5 text-[12px] leading-5 font-medium text-foreground hover:border-border-strong disabled:opacity-50"
                >
                  {alert.dismissLabel ?? "Dismiss all"}
                </button>
                <button
                  type="button"
                  onClick={() => dismiss(alert.id)}
                  aria-label="Hide for now"
                  title="Hide for now (comes back on your next visit; use Dismiss all to dismiss for good)"
                  className="grid size-5 shrink-0 place-items-center rounded-md opacity-60 hover:bg-black/5 hover:opacity-100"
                >
                  <X className="size-3.5" />
                </button>
              </>
            ) : (
              <button type="button" onClick={() => dismiss(alert.id)} aria-label="Dismiss" className="grid size-5 shrink-0 place-items-center rounded-md opacity-60 hover:bg-black/5 hover:opacity-100">
                <X className="size-3.5" />
              </button>
            )}
          </div>
        );
      })}
      {hiddenCount > 0 || expanded ? (
        <button type="button" onClick={() => setExpanded((value) => !value)} className="flex items-center gap-1 px-1 text-[12px] font-medium text-muted-foreground hover:text-foreground">
          <ChevronDown className={`size-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} />
          {expanded ? "Show fewer" : `${hiddenCount} more alert${hiddenCount === 1 ? "" : "s"}`}
        </button>
      ) : null}
    </div>
    ) : null}
    {hasFailed ? <FailedPostsReview /> : null}
    </>
  );
}
