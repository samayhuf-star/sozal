import Link from "next/link";
import { Bell } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { InlineError } from "@/components/inline-error";
import { NotificationList } from "@/components/notification-list";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { load } from "@/lib/load";
import { toNotificationView } from "@/lib/notifications";

export const dynamic = "force-dynamic";

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const user = await requireUser();
  const params = await searchParams;
  const filter = params.filter === "unread" ? "unread" : "all";
  const result = await load("notifications", async () => {
    const [rows, unread] = await Promise.all([
      prisma.notification.findMany({
        where: { userId: user.id, dismissedAt: null, ...(filter === "unread" ? { readAt: null } : {}) },
        orderBy: { createdAt: "desc" },
        take: 200,
        include: { workspace: { select: { name: true } } },
      }),
      prisma.notification.count({ where: { userId: user.id, dismissedAt: null, readAt: null } }),
    ]);
    return { items: rows.map(toNotificationView), unread };
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Notifications</h1>
          <p className="text-sm text-muted-foreground">Publishing results, account connection problems, sync results and background job failures.</p>
        </div>
        <div className="flex rounded-full bg-secondary p-1 text-sm">
          {(["all", "unread"] as const).map((key) => (
            <Link
              key={key}
              href={key === "all" ? "/dashboard/notifications" : "/dashboard/notifications?filter=unread"}
              className={`rounded-full px-3 py-1 capitalize ${filter === key ? "bg-card font-medium text-foreground shadow-[0_1px_2px_rgba(10,37,64,0.08)]" : "text-muted-foreground hover:text-foreground"}`}
            >
              {key}
              {key === "unread" && result.ok && result.data.unread > 0 ? ` (${result.data.unread})` : ""}
            </Link>
          ))}
        </div>
      </div>
      {!result.ok ? (
        <InlineError title="Couldn't load notifications" message={result.message} hint={result.hint} reference={result.reference} retryHref="/dashboard/notifications" />
      ) : result.data.items.length === 0 ? (
        <EmptyState
          icon={Bell}
          title={filter === "unread" ? "No unread notifications" : "No notifications yet"}
          description="When a post publishes or fails, an account disconnects, or a stats sync finishes, it shows up here."
          action={filter === "unread" ? { label: "Show all", href: "/dashboard/notifications" } : { label: "Go to Queue", href: "/dashboard" }}
        />
      ) : (
        <NotificationList items={result.data.items} unread={result.data.unread} />
      )}
    </div>
  );
}
