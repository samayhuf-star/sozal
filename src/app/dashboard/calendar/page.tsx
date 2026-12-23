import Link from "next/link";
import { CalendarDays } from "lucide-react";

import { CalendarBoard, CalendarLegend, type CalendarDay, type ChipTone } from "@/components/calendar-board";
import { EmptyState } from "@/components/empty-state";
import { InlineError } from "@/components/inline-error";
import { ScopedEmptyState, upcomingOnOtherBrands } from "@/components/queue-empty";
import { bulkAccountsFor } from "@/lib/bulk-accounts";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { load } from "@/lib/load";
import { effectiveDate, effectiveDateWhere, isLiveStatus } from "@/lib/post-dates";
import { platformById } from "@/lib/platforms";
import { dayKey, formatInZone, monthGrid, monthKey, mondayIndex, shiftDayKey, timeInZone, zonedInputToUtc } from "@/lib/time";

export const metadata = { title: "Calendar" };

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; cursor?: string; account?: string; network?: string }>;
}) {
  const user = await requireUser();
  const { current, scope, all, memberships } = await resolveWorkspace(user.id);
  if (!current) return null;
  const params = await searchParams;
  const view = params.view === "week" || params.view === "list" ? params.view : "month";
  const zone = current.workspace.timezone;
  const today = dayKey(new Date(), zone);
  const cursor = params.cursor && /^\d{4}-\d{2}-\d{2}$/.test(params.cursor) ? params.cursor : view === "month" ? `${today.slice(0, 8)}01` : today;

  const days = view === "week" || view === "list" ? weekDays(cursor, zone) : monthGrid(cursor, zone).map((key) => key);
  const rangeStart = zonedStart(days[0], zone);
  const rangeEnd = zonedStart(shiftDayKey(days[days.length - 1], 1, zone), zone);

  const scopeIds = scope.map((member) => member.workspaceId);
  const editableIds = scope.filter((member) => hasRole(member.role, "EDITOR")).map((member) => member.workspaceId);
  const brandNames = new Map(scope.map((member) => [member.workspaceId, member.workspace.name]));
  const selfHref = `/dashboard/calendar?${new URLSearchParams({ view, cursor, ...(params.account ? { account: params.account } : {}), ...(params.network ? { network: params.network } : {}) }).toString()}`;

  // Every status is shown, drafts and PUBLISHING included (future posts handed to Post for Me stay PUBLISHING until due).
  const loaded = await load("calendar", async () => {
    const [posts, accounts, totalInScope] = await Promise.all([
      prisma.post.findMany({
        where: {
          workspaceId: { in: scopeIds },
          // Dismissed posts stay out of every view (same rule as the Queue).
          dismissedAt: null,
          // Published posts sit on the day they went out (publishedAt), everything else on its scheduled day.
          ...effectiveDateWhere(rangeStart, rangeEnd),
        },
        include: {
          targets: { include: { socialAccount: true } },
          media: { include: { mediaAsset: true }, orderBy: { sortOrder: "asc" } },
        },
        orderBy: [{ scheduledAt: "asc" }, { createdAt: "asc" }],
      }),
      prisma.socialAccount.findMany({ where: { workspaceId: { in: scopeIds } }, orderBy: { username: "asc" } }),
      prisma.post.count({ where: { workspaceId: { in: scopeIds }, dismissedAt: null } }),
    ]);
    return { posts, accounts, totalInScope };
  });
  if (!loaded.ok) {
    return (
      <div className="space-y-6">
        <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Calendar</h1>
        <InlineError title="Couldn't load the calendar" message={loaded.message} hint={loaded.hint ?? "Try again in a moment."} reference={loaded.reference} retryHref={selfHref} />
      </div>
    );
  }
  const { posts, accounts, totalInScope } = loaded.data;
  const now = nowMs();

  const filtered = posts.filter((post) => {
    if (params.account && !post.targets.some((target) => target.socialAccountId === params.account)) return false;
    if (params.network && !post.targets.some((target) => target.socialAccount.platform === params.network)) return false;
    return true;
  });

  const byDay = new Map<string, CalendarDay>();
  for (const key of days) {
    const inMonth = key.slice(0, 7) === monthKey(zonedStart(cursor, zone), zone);
    byDay.set(key, { key, label: labelFor(key, zone, view), inMonth, posts: [] });
  }
  for (const post of filtered) {
    const instant = effectiveDate(post) ?? post.createdAt;
    const key = dayKey(instant, zone);
    const bucket = byDay.get(key);
    if (!bucket) continue;
    const tone: ChipTone =
      post.status === "DRAFT"
        ? "draft"
        : post.status === "PUBLISHING"
          ? post.scheduledAt && post.scheduledAt.getTime() > now
            ? "handed"
            : "publishing"
          : post.status === "PUBLISHED"
            ? "published"
            : post.status === "FAILED" || post.status === "PARTIAL"
              ? "failed"
              : "scheduled";
    bucket.posts.push({
      id: post.id,
      title: (post.title || post.caption).slice(0, 42) || "Untitled",
      time: isLiveStatus(post.status) ? timeInZone(instant, zone) : post.scheduledAt ? timeInZone(post.scheduledAt, zone) : "no date",
      status: post.status,
      tone,
      undated: !post.scheduledAt,
      // Drafts without a date stay put: they have no time to keep when moved.
      draggable: (post.status === "DRAFT" && Boolean(post.scheduledAt)) || post.status === "SCHEDULED" || post.status === "FAILED",
      account: post.targets[0]?.socialAccount.username ?? "",
      workspaceId: post.workspaceId,
      targets: post.targets.map((target) => ({ platform: target.socialAccount.platform, status: target.status, account: `@${target.socialAccount.username}` })),
      brand: all ? brandNames.get(post.workspaceId) : undefined,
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
          <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Calendar</h1>
          <p className="text-sm text-muted-foreground">{formatInZone(zonedStart(cursor, zone), zone, { hour: undefined, minute: undefined, month: "long", year: "numeric", day: undefined })}</p>
        </div>
        <div className="flex max-w-full flex-wrap gap-2 text-sm">
          <Link className="rounded-full bg-secondary px-3 py-1.5" href={query({ cursor: previous })}>Previous</Link>
          <Link className="rounded-full bg-primary px-3 py-1.5 text-primary-foreground" href={query({ cursor: today })}>Today</Link>
          <Link className="rounded-full bg-secondary px-3 py-1.5" href={query({ cursor: next })}>Next</Link>
          <span className="inline-flex rounded-full bg-secondary p-1">
            {(["month", "week", "list"] as const).map((item) => (
              <Link key={item} className={`rounded-full px-3 py-1 capitalize ${view === item ? "bg-card font-medium text-foreground shadow-[0_1px_2px_rgba(10,37,64,0.08)]" : "text-muted-foreground hover:text-foreground"}`} href={query({ view: item })}>
                {item}
              </Link>
            ))}
          </span>
        </div>
      </div>
      <form className="flex max-w-full flex-wrap gap-2" action="/dashboard/calendar">
        <input type="hidden" name="view" value={view} />
        <input type="hidden" name="cursor" value={cursor} />
        <select name="account" defaultValue={params.account ?? ""} className="max-w-full min-w-0 rounded-full border border-input bg-card px-3 py-2 text-sm">
          <option value="">All accounts</option>
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>{platformById(account.platform)?.label} @{account.username}</option>
          ))}
        </select>
        <select name="network" defaultValue={params.network ?? ""} className="max-w-full min-w-0 rounded-full border border-input bg-card px-3 py-2 text-sm">
          <option value="">All networks</option>
          {Array.from(new Set(accounts.map((account) => account.platform))).map((platform) => (
            <option key={platform} value={platform}>{platformById(platform)?.label}</option>
          ))}
        </select>
        <button className="rounded-full bg-secondary px-4 py-2 text-sm" type="submit">Filter</button>
      </form>
      <CalendarLegend />
      {filtered.length === 0 ? (
        params.account || params.network ? (
          <EmptyState
            compact
            icon={CalendarDays}
            title="No posts match these filters"
            description="Nothing in this range goes to the selected account or network."
            action={{ label: "Clear filters", href: `/dashboard/calendar?${new URLSearchParams({ view, cursor }).toString()}`, variant: "secondary" }}
          />
        ) : totalInScope === 0 ? (
          <ScopedEmptyState
            icon={CalendarDays}
            brandName={current.workspace.name}
            all={all}
            otherCount={all ? 0 : await upcomingOnOtherBrands(memberships.map((member) => member.workspaceId), scopeIds)}
            description="Scheduled posts and drafts show up on the calendar."
          />
        ) : (
          <EmptyState
            compact
            icon={CalendarDays}
            title={`Nothing in this ${view === "month" ? "month" : "week"}`}
            description={`${all ? "Your brands have" : `${current.workspace.name} has`} ${totalInScope} post${totalInScope === 1 ? "" : "s"} on other dates. Move to another ${view === "month" ? "month" : "week"} or create a post.`}
            action={{ label: "Create a post", href: "/dashboard/compose" }}
            secondaryAction={{ label: "Next 30 days", href: "/dashboard/upcoming" }}
          />
        )
      ) : null}
      <CalendarBoard view={view === "list" ? "list" : view} days={Array.from(byDay.values())} canEdit={editableIds.length > 0} accounts={await bulkAccountsFor(editableIds)} />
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

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- callers pass the zone; kept for a stable signature
function shiftMonth(cursor: string, delta: number, _zone: string) {
  const [year, month] = cursor.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return dayKey(date, "UTC").slice(0, 8) + "01";
}

/** Request-time clock (kept out of the component body for the react purity lint). */
function nowMs() {
  return Date.now();
}
