import Link from "next/link";

import { CalendarBoard, type CalendarDay } from "@/components/calendar-board";
import { requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { platformById } from "@/lib/platforms";
import { dayKey, formatInZone, monthGrid, monthKey, mondayIndex, shiftDayKey, timeInZone, zonedInputToUtc } from "@/lib/time";

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; cursor?: string; account?: string; network?: string }>;
}) {
  const user = await requireUser();
  const { current, scope } = await resolveWorkspace(user.id);
  if (!current) return null;
  const params = await searchParams;
  const view = params.view === "week" || params.view === "list" ? params.view : "month";
  const zone = current.workspace.timezone;
  const today = dayKey(new Date(), zone);
  const cursor = params.cursor && /^\d{4}-\d{2}-\d{2}$/.test(params.cursor) ? params.cursor : view === "month" ? `${today.slice(0, 8)}01` : today;

  const days = view === "week" || view === "list" ? weekDays(cursor, zone) : monthGrid(cursor, zone).map((key) => key);
  const rangeStart = zonedStart(days[0], zone);
  const rangeEnd = zonedStart(shiftDayKey(days[days.length - 1], 1, zone), zone);

  const posts = await prisma.post.findMany({
    where: {
      workspaceId: { in: scope.map((member) => member.workspaceId) },
      OR: [
        { scheduledAt: { gte: rangeStart, lt: rangeEnd } },
        { scheduledAt: null, createdAt: { gte: rangeStart, lt: rangeEnd } },
      ],
    },
    include: {
      targets: { include: { socialAccount: true } },
      media: { include: { mediaAsset: true }, orderBy: { sortOrder: "asc" } },
    },
    orderBy: { scheduledAt: "asc" },
  });

  const filtered = posts.filter((post) => {
    if (params.account && !post.targets.some((target) => target.socialAccountId === params.account)) return false;
    if (params.network && !post.targets.some((target) => target.socialAccount.platform === params.network)) return false;
    return true;
  });

  const accounts = await prisma.socialAccount.findMany({ where: { workspaceId: { in: scope.map((member) => member.workspaceId) } }, orderBy: { username: "asc" } });
  const byDay = new Map<string, CalendarDay>();
  for (const key of days) {
    const inMonth = key.slice(0, 7) === monthKey(zonedStart(cursor, zone), zone);
    byDay.set(key, { key, label: labelFor(key, zone, view), inMonth, posts: [] });
  }
  for (const post of filtered) {
    const instant = post.scheduledAt ?? post.createdAt;
    const key = dayKey(instant, zone);
    const bucket = byDay.get(key);
    if (!bucket) continue;
    bucket.posts.push({
      id: post.id,
      title: post.caption.slice(0, 42) || "Untitled",
      time: post.scheduledAt ? timeInZone(post.scheduledAt, zone) : "draft",
      status: post.status,
      draggable: post.status === "DRAFT" || post.status === "SCHEDULED" || post.status === "FAILED",
      account: post.targets[0]?.socialAccount.username ?? "",
      media: post.media.map((item) => ({
        id: item.mediaAsset.id,
        url: item.mediaAsset.publicUrl ?? `/api/media/file/${item.mediaAssetId}`,
        kind: item.mediaAsset.kind,
        contentType: item.mediaAsset.contentType,
      })),
    });
  }

  const previous = view === "month" ? shiftMonth(cursor, -1, zone) : shiftDayKey(cursor, -7, zone);
  const next = view === "month" ? shiftMonth(cursor, 1, zone) : shiftDayKey(cursor, 7, zone);
  const query = (extra: Record<string, string>) => {
    const search = new URLSearchParams({ view, cursor, ...extra });
    if (params.account) search.set("account", params.account);
    if (params.network) search.set("network", params.network);
    for (const [key, value] of Object.entries(extra)) search.set(key, value);
    return `/dashboard/calendar?${search.toString()}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-normal tracking-[-0.02em]">Calendar</h1>
          <p className="text-sm text-muted-foreground">{formatInZone(zonedStart(cursor, zone), zone, { hour: undefined, minute: undefined, month: "long", year: "numeric", day: undefined })}</p>
        </div>
        <div className="flex max-w-full flex-wrap gap-2 text-sm">
          <Link className="rounded-full bg-secondary px-3 py-1.5" href={query({ cursor: previous })}>Previous</Link>
          <Link className="rounded-full bg-primary px-3 py-1.5 text-primary-foreground" href={query({ cursor: today })}>Today</Link>
          <Link className="rounded-full bg-secondary px-3 py-1.5" href={query({ cursor: next })}>Next</Link>
          <span className="inline-flex rounded-full bg-secondary p-1">
            {(["month", "week", "list"] as const).map((item) => (
              <Link key={item} className={`rounded-full px-3 py-1 capitalize ${view === item ? "bg-background" : "text-muted-foreground"}`} href={query({ view: item })}>
                {item}
              </Link>
            ))}
          </span>
        </div>
      </div>
      <form className="flex max-w-full flex-wrap gap-2" action="/dashboard/calendar">
        <input type="hidden" name="view" value={view} />
        <input type="hidden" name="cursor" value={cursor} />
        <select name="account" defaultValue={params.account ?? ""} className="max-w-full min-w-0 rounded-full border border-input bg-background px-3 py-2 text-sm">
          <option value="">All accounts</option>
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>{platformById(account.platform)?.label} @{account.username}</option>
          ))}
        </select>
        <select name="network" defaultValue={params.network ?? ""} className="max-w-full min-w-0 rounded-full border border-input bg-background px-3 py-2 text-sm">
          <option value="">All networks</option>
          {Array.from(new Set(accounts.map((account) => account.platform))).map((platform) => (
            <option key={platform} value={platform}>{platformById(platform)?.label}</option>
          ))}
        </select>
        <button className="rounded-full bg-secondary px-4 py-2 text-sm" type="submit">Filter</button>
      </form>
      <CalendarBoard view={view === "list" ? "list" : view} days={Array.from(byDay.values())} />
    </div>
  );
}

function weekDays(cursor: string, zone: string) {
  const offset = mondayIndex(cursor, zone);
  const start = shiftDayKey(cursor, -offset, zone);
  return Array.from({ length: 7 }, (_, index) => shiftDayKey(start, index, zone));
}

function labelFor(key: string, zone: string, view: string) {
  const date = zonedStart(key, zone);
  if (view === "month") return new Intl.DateTimeFormat("en-US", { timeZone: zone, day: "numeric" }).format(date);
  return new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short", day: "numeric" }).format(date);
}

function zonedStart(key: string, zone: string) {
  return zonedInputToUtc(`${key}T00:00`, zone);
}

function shiftMonth(cursor: string, delta: number, _zone: string) {
  const [year, month] = cursor.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return dayKey(date, "UTC").slice(0, 8) + "01";
}
