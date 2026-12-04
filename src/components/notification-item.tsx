"use client";

import Link from "next/link";
import { AlertTriangle, Bell, CheckCircle2, Info, X, XCircle } from "lucide-react";

import type { NotificationView } from "@/lib/notifications";

const ICONS = { info: Info, success: CheckCircle2, warning: AlertTriangle, error: XCircle } as const;
const TONES = {
  info: "bg-secondary text-muted-foreground",
  success: "bg-[#e6f4ea] text-[#1e7a3c] dark:bg-[#1e3a28] dark:text-[#7dd69a]",
  warning: "bg-[#fff4e0] text-[#9a6200] dark:bg-[#3a2e14] dark:text-[#f0c060]",
  error: "bg-[var(--rose-tile)] text-destructive",
} as const;

export function timeAgo(iso: string) {
  const delta = Date.now() - Date.parse(iso);
  const mins = Math.round(delta / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 36) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export function NotificationItem({
  item,
  onOpen,
  onDismiss,
  onRead,
}: {
  item: NotificationView;
  onOpen?: () => void;
  onDismiss?: () => void;
  onRead?: () => void;
}) {
  const Icon = ICONS[item.severity] ?? Bell;
  return (
    <div className={`group flex items-start gap-3 rounded-xl px-3 py-2.5 ${item.read ? "" : "bg-secondary/60"}`}>
      <span className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg ${TONES[item.severity]}`}>
        <Icon className="size-4" strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1">
        <p className={`text-[13px] leading-snug ${item.read ? "" : "font-medium"}`}>{item.title}</p>
        {item.body ? <p className="mt-0.5 line-clamp-2 text-[12px] text-muted-foreground">{item.body}</p> : null}
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
          <span>{timeAgo(item.createdAt)}</span>
          {item.brand ? <span>· {item.brand}</span> : null}
          {item.actionUrl ? (
            <Link href={item.actionUrl} onClick={onOpen} className="font-medium text-foreground underline-offset-2 hover:underline">
              {item.actionLabel ?? "Open"}
            </Link>
          ) : null}
          {!item.read && onRead ? (
            <button type="button" onClick={onRead} className="hover:text-foreground">
              Mark read
            </button>
          ) : null}
        </div>
      </div>
      {onDismiss ? (
        <button type="button" onClick={onDismiss} aria-label="Dismiss notification" className="grid size-6 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground">
          <X className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}
