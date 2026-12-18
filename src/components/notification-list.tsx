"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { dismissNotification, markAllNotificationsRead, markNotificationRead } from "@/actions/notifications";
import { NotificationItem } from "@/components/notification-item";
import { runAction } from "@/lib/action-toast";
import type { NotificationView } from "@/lib/notifications";

export function NotificationList({ items: initial, unread }: { items: NotificationView[]; unread: number }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [pending, startTransition] = useTransition();

  return (
    <div className="space-y-3">
      {unread > 0 ? (
        <div className="flex justify-end">
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                setItems((list) => list.map((item) => ({ ...item, read: true })));
                await runAction(markAllNotificationsRead(), { loading: "Marking all as read…", success: "All notifications marked as read" });
                router.refresh();
              })
            }
            className="h-8 rounded-full px-3 text-sm shadow-[0_0_0_1px_var(--border)]"
          >
            Mark all read
          </button>
        </div>
      ) : null}
      <div className="divide-y divide-divider rounded-xl p-1.5 border border-border bg-card shadow-card">
        {items.map((item) => (
          <NotificationItem
            key={item.id}
            item={item}
            onOpen={() => {
              if (!item.read) void markNotificationRead(item.id);
            }}
            onRead={() =>
              startTransition(async () => {
                setItems((list) => list.map((row) => (row.id === item.id ? { ...row, read: true } : row)));
                await markNotificationRead(item.id);
                router.refresh();
              })
            }
            onDismiss={() =>
              startTransition(async () => {
                setItems((list) => list.filter((row) => row.id !== item.id));
                await runAction(dismissNotification(item.id), { success: "Notification dismissed" });
                router.refresh();
              })
            }
          />
        ))}
      </div>
    </div>
  );
}
