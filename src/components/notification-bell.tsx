"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Bell } from "lucide-react";

import { dismissNotification, fetchNotifications, markAllNotificationsRead, markNotificationRead } from "@/actions/notifications";
import { NotificationItem } from "@/components/notification-item";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { runAction } from "@/lib/action-toast";
import type { NotificationView } from "@/lib/notifications";

/** Bell with unread badge; opens the latest 20 notifications. */
export function NotificationBell({ initial, unread: initialUnread }: { initial: NotificationView[]; unread: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState(initial);
  const [unread, setUnread] = useState(initialUnread);
  const [, startTransition] = useTransition();
  const [lastServer, setLastServer] = useState({ initial, initialUnread });

  // Keep in sync with fresh server props after router.refresh().
  if (lastServer.initial !== initial || lastServer.initialUnread !== initialUnread) {
    setLastServer({ initial, initialUnread });
    setItems(initial);
    setUnread(initialUnread);
  }

  function reload() {
    startTransition(async () => {
      const result = await fetchNotifications();
      if (result.ok) {
        setItems(result.notifications);
        setUnread(result.unread);
      }
    });
  }

  function markRead(id: string) {
    setItems((list) => list.map((item) => (item.id === id ? { ...item, read: true } : item)));
    setUnread((count) => Math.max(0, count - 1));
    startTransition(async () => {
      await markNotificationRead(id);
    });
  }

  function dismiss(id: string) {
    const target = items.find((item) => item.id === id);
    setItems((list) => list.filter((item) => item.id !== id));
    if (target && !target.read) setUnread((count) => Math.max(0, count - 1));
    startTransition(async () => {
      await dismissNotification(id);
    });
  }

  function markAll() {
    setItems((list) => list.map((item) => ({ ...item, read: true })));
    setUnread(0);
    startTransition(async () => {
      await runAction(markAllNotificationsRead(), { success: "All notifications marked as read" });
      router.refresh();
    });
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) reload();
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
          className="relative grid size-9 place-items-center rounded-full hover:bg-secondary"
        >
          <Bell className="size-[18px]" strokeWidth={1.75} />
          {unread > 0 ? (
            <span className="absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] leading-none font-semibold text-white">
              {unread > 99 ? "99+" : unread}
            </span>
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(92vw,380px)] gap-0 p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <p className="text-sm font-medium">Notifications</p>
          {unread > 0 ? (
            <button type="button" onClick={markAll} className="text-[12px] text-muted-foreground hover:text-foreground">
              Mark all read
            </button>
          ) : null}
        </div>
        <div className="max-h-[60vh] overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="text-sm font-medium">You&apos;re all caught up</p>
              <p className="mt-1 text-[12px] text-muted-foreground">Published and failed posts, disconnected accounts and sync results show up here.</p>
            </div>
          ) : (
            items.map((item) => (
              <NotificationItem
                key={item.id}
                item={item}
                onOpen={() => {
                  if (!item.read) markRead(item.id);
                  setOpen(false);
                }}
                onRead={() => markRead(item.id)}
                onDismiss={() => dismiss(item.id)}
              />
            ))
          )}
        </div>
        <Link href="/dashboard/notifications" onClick={() => setOpen(false)} className="block border-t border-border px-4 py-2.5 text-center text-[13px] font-medium hover:bg-secondary/60">
          View all
        </Link>
      </PopoverContent>
    </Popover>
  );
}
