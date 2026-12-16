"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, ChevronDown, Info, X, XCircle } from "lucide-react";

import { dismissAlert } from "@/actions/notifications";
import type { DashboardAlert } from "@/lib/alerts";

const STORAGE_KEY = "sozal:dismissed-alerts";
const STYLES = {
  error: { box: "bg-[var(--rose-tile)]", icon: XCircle, iconClass: "text-destructive" },
  warning: { box: "bg-[#fff4e0] dark:bg-[#3a2e14]", icon: AlertTriangle, iconClass: "text-[#9a6200] dark:text-[#f0c060]" },
  info: { box: "bg-secondary", icon: Info, iconClass: "text-muted-foreground" },
} as const;

/** Persistent alerts above dashboard content. Shows 2, then "N more". Every alert can be dismissed; it is remembered for the user and returns only if the alert changes. */
export function AlertBanners({ alerts }: { alerts: DashboardAlert[] }) {
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [expanded, setExpanded] = useState(false);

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
  if (visible.length === 0) return null;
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
    void dismissAlert(id);
  }

  return (
    <div className="mb-5 space-y-2" aria-live="polite">
      {shown.map((alert) => {
        const style = STYLES[alert.level];
        const Icon = style.icon;
        return (
          <div key={alert.id} role={alert.level === "error" ? "alert" : "status"} className={`flex items-start gap-2.5 rounded-2xl px-3.5 py-2.5 text-[13px] ${style.box}`}>
            <Icon className={`mt-0.5 size-4 shrink-0 ${style.iconClass}`} strokeWidth={1.75} />
            <p className="min-w-0 flex-1 leading-5">{alert.message}</p>
            {alert.actionUrl ? (
              <Link href={alert.actionUrl} className="shrink-0 rounded-full bg-background px-3 py-0.5 text-[12px] leading-5 font-medium shadow-[0_0_0_1px_var(--border)]">
                {alert.actionLabel ?? "Open"}
              </Link>
            ) : null}
            {true ? (
              <button type="button" onClick={() => dismiss(alert.id)} aria-label="Dismiss" className="grid size-5 shrink-0 place-items-center rounded-full text-muted-foreground hover:text-foreground">
                <X className="size-3.5" />
              </button>
            ) : null}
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
  );
}
