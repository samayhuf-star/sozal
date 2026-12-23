import Link from "next/link";
import { BarChart3, Link2Off } from "lucide-react";

import { DateRangePicker } from "@/components/date-range-picker";
import { EmptyState } from "@/components/empty-state";
import { InlineError } from "@/components/inline-error";
import { NetworkMark } from "@/components/network-mark";
import { StatsRefreshButton } from "@/components/stats-refresh-button";
import { checkAccountHealth } from "@/lib/account-health-check";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { rangeQuery, resolveDateRange } from "@/lib/date-range";
import { load } from "@/lib/load";
import { youtubeKeyConfigured } from "@/lib/stats/followers";
import { METRICS, X_PAID_OPTIONS } from "@/lib/stats/notes";
import { statsReport, type AccountStatsRow, type Cell, type CellStatus } from "@/lib/stats/report";
import { formatInZone } from "@/lib/time";
import { aggregateViewsLabel, VIEWS_LABEL_TEXT } from "@/lib/views-label";

export const metadata = { title: "Stats" };

export const dynamic = "force-dynamic";

const LABELS = { views: "Views", likes: "Likes", comments: "Comments", shares: "Shares" } as const;

function fmt(value: number | null) {
  return value === null ? "0" : value.toLocaleString("en-US");
}

function signed(value: number | null) {
  if (value === null) return null;
  return value > 0 ? `+${value.toLocaleString("en-US")}` : value.toLocaleString("en-US");
}

/** Live Post for Me connection check (cached 10 min). Never blocks the page for long or breaks it. */
async function refreshHealth(workspaceIds: string[]) {
  try {
    await Promise.race([checkAccountHealth({ workspaceIds }), new Promise((resolve) => setTimeout(resolve, 4000))]);
  } catch (error) {
    console.error("[sozal] stats health check", error instanceof Error ? error.message : error);
  }
}

export default async function StatsPage({ searchParams }: { searchParams: Promise<{ range?: string; from?: string; to?: string }> }) {
  const user = await requireUser();
  const { current, all, scope } = await resolveWorkspace(user.id);
  if (!current) return null;
  const params = await searchParams;
  const zone = current.workspace.timezone;
  const range = resolveDateRange(params, zone);
  const workspaceIds = scope.map((member) => member.workspaceId);
  const brands = new Map(scope.map((member) => [member.workspaceId, member.workspace.name]));
  const canRefresh = scope.some((member) => hasRole(member.role, "ADMIN"));
  const selfHref = `/dashboard/stats?${rangeQuery(range)}`;

  await refreshHealth(workspaceIds);
  const loaded = await load("stats", async () => statsReport({ workspaceIds, brands, range, youtubeKey: await youtubeKeyConfigured() }));

  const header = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">Stats</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Followers and post numbers for every account on {all ? `all ${scope.length} brands` : current.workspace.name}, read every morning and on Refresh now. Includes posts made outside Sozal.
            {loaded.ok ? (loaded.data.lastReading ? ` Last read ${formatInZone(loaded.data.lastReading, zone)}.` : " Not read yet.") : null}
          </p>
        </div>
        {canRefresh ? <StatsRefreshButton /> : null}
      </div>
      <DateRangePicker range={range} basePath="/dashboard/stats" />
    </div>
  );

  if (!loaded.ok) {
    return (
      <div className="space-y-6">
        {header}
        <InlineError title="Couldn't load stats." message={loaded.message} hint={loaded.hint} reference={loaded.reference} retryHref={selfHref} />
      </div>
    );
  }

  const { rows, totals, totalsLabelKinds, followers, topPosts, basis, postsInWindow, disconnected, emptyLabel, broaderRange } = loaded.data;
  const totalsLabelKind = aggregateViewsLabel(totalsLabelKinds);
  const totalsMissing = totalsLabelKind ? VIEWS_LABEL_TEXT[totalsLabelKind] : postsInWindow === 0 ? emptyLabel : VIEWS_LABEL_TEXT.not_shared;
  const maxViews = Math.max(1, ...rows.map((row) => row.numbers.views ?? 0));
  const basisText =
    basis === "gained"
      ? `Gained ${range.label.toLowerCase()} (difference between readings)`
      : basis === "mixed"
        ? "Gains where readings exist, else posts made in this window"
        : "Posts made in this window (lifetime numbers)";
  const hasX = rows.some((row) => row.platform === "X");

  return (
    <div className="space-y-8">
      {header}

      {rows.length === 0 ? (
        <EmptyState
          icon={BarChart3}
          title={all ? "No connected accounts on any brand" : `No connected accounts on ${current.workspace.name}`}
          description="Stats read followers and post numbers from connected accounts. Connect one to start."
          action={{ label: "Connect an account", href: "/dashboard/accounts" }}
        />
      ) : (
        <>
          {disconnected > 0 ? (
            <div className="flex items-start gap-3 rounded-lg border border-danger-border bg-danger-soft px-4 py-3 text-sm text-danger-ink">
              <Link2Off className="mt-0.5 size-4 shrink-0 text-destructive" />
              <p className="min-w-0 flex-1">
                {disconnected} account{disconnected === 1 ? " is" : "s are"} not connected, so {disconnected === 1 ? "its" : "their"} numbers can&apos;t be read.
              </p>
              <Link href="/dashboard/accounts" className="shrink-0 rounded-md border border-danger-border bg-card px-3 py-1 text-[13px] font-medium text-danger-ink hover:bg-danger-soft">
                Reconnect
              </Link>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Tile label="Followers" value={followers === null ? "Not shared" : fmt(followers)} hint="Current, where the network shares it" />
            {METRICS.map((key) => (
              <Tile
                key={key}
                label={LABELS[key]}
                value={totals[key] !== null ? fmt(totals[key]) : postsInWindow === 0 ? "No posts" : key === "views" ? totalsMissing : "Not shared"}
                hint={totals[key] === null && postsInWindow === 0 ? emptyLabel : basisText}
              />
            ))}
          </div>
          <p className="-mt-5 text-[12px] text-muted-foreground">
            {postsInWindow} post{postsInWindow === 1 ? "" : "s"} made in this window across these accounts.{" "}
            {basis === "gained"
              ? "Totals are what posts gained between the reading at the start of the window and the latest reading in it."
              : range.days <= 14
                ? "For short windows Sozal counts posts made in the window with their lifetime numbers (Daily stats sync at 8:30 AM BDT)."
                : "There's no reading from the start of this window, so totals are the lifetime numbers of posts made in it. Gains show once two readings bracket the window."}
            {broaderRange ? (
              <>
                {" "}
                <Link href={`/dashboard/stats?${rangeQuery({ key: broaderRange })}`} className="whitespace-nowrap underline underline-offset-2 hover:text-foreground">
                  Show last {broaderRange === "30d" ? "30" : "90"} days
                </Link>
              </>
            ) : null}
          </p>

          <div className="rounded-xl bg-card p-5 border border-border shadow-card">
            <h2 className="text-sm font-medium">Views by account · {range.label}</h2>
            <ul className="mt-4 space-y-2.5">
              {rows.map((row) => (
                <li key={row.accountId} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 text-[13px]">
                  <span className="flex min-w-0 items-center gap-2">
                    <NetworkMark platform={row.platform} size="sm" />
                    <span className="truncate">@{row.username}</span>
                  </span>
                  <span className="h-2.5 rounded-full bg-secondary">
                    <span className="block h-full rounded-full bg-primary/80" style={{ width: `${Math.round(((row.numbers.views ?? 0) / maxViews) * 100)}%` }} />
                  </span>
                  <span className="w-44 text-right text-[12px] leading-snug text-muted-foreground tabular-nums">
                    {!row.connected ? <span className="text-destructive">Not connected</span> : row.numbers.views === null ? (row.viewsLabel?.text ?? VIEWS_LABEL_TEXT.not_shared) : fmt(row.numbers.views)}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {/* Mobile: one card per account */}
          <ul className="space-y-3 md:hidden">
            {rows.map((row) => (
              <AccountCard key={row.accountId} row={row} zone={zone} all={all} days={range.days} />
            ))}
          </ul>

          {/* Desktop: table */}
          <div className="hidden rounded-xl border border-border bg-card shadow-card md:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-muted text-left text-[12px] text-muted-foreground">
                <tr className="border-b border-border">
                  <th className="px-4 py-2.5 font-normal">Account</th>
                  <th className="px-3 py-2.5 text-right font-normal">Followers</th>
                  {METRICS.map((key) => (
                    <th key={key} className="px-3 py-2.5 text-right font-normal">{LABELS[key]}</th>
                  ))}
                  <th className="px-3 py-2.5 text-right font-normal">Posts in window</th>
                  <th className="px-4 py-2.5 font-normal">Trend</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider">
                {rows.map((row) => (
                  <AccountRow key={row.accountId} row={row} zone={zone} all={all} days={range.days} />
                ))}
              </tbody>
            </table>
            </div>
          </div>

          {topPosts.length > 0 ? (
            <div className="space-y-3">
              <h2 className="text-sm font-medium">Top posts · {range.label}</h2>
              <ul className="divide-y divide-divider rounded-xl border border-border bg-card shadow-card">
                {topPosts.map((post) => (
                  <li key={post.key} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                    <span className="flex min-w-0 items-center gap-2">
                      <NetworkMark platform={post.platform} size="sm" />
                      {post.url ? (
                        <a href={post.url} target="_blank" rel="noreferrer" className="truncate hover:underline">{post.caption || "Untitled post"}</a>
                      ) : (
                        <span className="truncate">{post.caption || "Untitled post"}</span>
                      )}
                    </span>
                    <span className="shrink-0 text-muted-foreground tabular-nums">
                      {post.basis === "gained" ? "+" : ""}
                      {post.value.toLocaleString("en-US")} views
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {hasX ? (
            <details className="rounded-xl border border-border bg-card px-4 py-3 text-sm">
              <summary className="cursor-pointer font-medium">How to get more X numbers</summary>
              <div className="mt-2 space-y-2 text-muted-foreground">
                <p>
                  X per-post numbers (impressions, likes, replies, reposts) are synced from Post for Me, while X follower counts need X&apos;s own paid API, which Sozal doesn&apos;t use. For reference (check current price on developer.x.com):
                </p>
                <ul className="list-disc space-y-1 pl-5">
                  {X_PAID_OPTIONS.map((option) => (
                    <li key={option.name}>
                      <span className="font-medium text-foreground">{option.name}</span>: {option.price}. {option.note}
                    </li>
                  ))}
                </ul>
              </div>
            </details>
          ) : null}
        </>
      )}
    </div>
  );
}

function StatusText({ status, align = "right" }: { status: CellStatus; align?: "right" | "left" }) {
  const tone = status.tone === "error" ? "text-destructive" : status.tone === "warn" ? "text-warning-ink" : "text-muted-foreground";
  const body = status.href ? (
    <Link
      href={status.href}
      className={
        status.tone === "error"
          ? "inline-flex rounded-full border border-danger-border bg-danger-soft px-2.5 py-1 font-medium text-danger-ink hover:bg-destructive/15"
          : `underline underline-offset-2 ${tone}`
      }
    >
      {status.text}
    </Link>
  ) : (
    <span className={tone}>{status.text}</span>
  );
  return (
    <span className={`block text-[12px] leading-snug ${align === "right" ? "text-right" : ""}`} title={status.note}>
      {body}
      {status.note ? <span className="mt-0.5 block text-[11px] text-muted-foreground/80">{status.note}</span> : null}
    </span>
  );
}

function CellValue({ cell }: { cell: Cell }) {
  if (cell.status) return <StatusText status={cell.status} />;
  return (
    <span className="block text-right tabular-nums" title={cell.note}>
      {fmt(cell.value)}
      {cell.note ? <span className="block text-[11px] text-muted-foreground">{cell.note}</span> : null}
    </span>
  );
}

function AccountMeta({ row, zone, all }: { row: AccountStatsRow; zone: string; all: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <NetworkMark platform={row.platform} size="sm" />
      <div className="min-w-0">
        <p className="truncate font-medium">@{row.username}</p>
        <p className="text-[12px] text-muted-foreground">
          {row.network}
          {all && row.brand ? ` · ${row.brand}` : ""}
          {row.capturedAt ? ` · read ${formatInZone(row.capturedAt, zone, { hour: undefined, minute: undefined })}` : " · not read yet"}
        </p>
        {row.readError ? <p className="mt-1 max-w-xs text-[12px] text-destructive">Last reading failed: {row.readError}</p> : null}
      </div>
    </div>
  );
}

function FollowersCell({ row, days }: { row: AccountStatsRow; days: number }) {
  const change = signed(row.followersChange);
  return (
    <>
      <CellValue cell={row.followers} />
      {change ? <span className={`block text-right text-[12px] ${row.followersChange! < 0 ? "text-destructive" : "text-muted-foreground"}`}>{change} in {days}d</span> : null}
    </>
  );
}

function AccountRow({ row, zone, all, days }: { row: AccountStatsRow; zone: string; all: boolean; days: number }) {
  return (
    <tr className="align-top">
      <td className="px-4 py-3">
        <AccountMeta row={row} zone={zone} all={all} />
      </td>
      <td className="px-3 py-3">
        <FollowersCell row={row} days={days} />
      </td>
      {row.mergedStatus ? (
        <td colSpan={4} className="px-3 py-3">
          <StatusText status={row.mergedStatus} align="left" />
        </td>
      ) : (
        METRICS.map((key) => (
          <td key={key} className="px-3 py-3">
            <CellValue cell={row.metrics[key]} />
          </td>
        ))
      )}
      <td className="px-3 py-3 text-right tabular-nums">{row.postsInWindow}</td>
      <td className="px-4 py-3">
        <Sparkline points={row.trend} />
      </td>
    </tr>
  );
}

function AccountCard({ row, zone, all, days }: { row: AccountStatsRow; zone: string; all: boolean; days: number }) {
  return (
    <li className="rounded-xl bg-card p-4 border border-border shadow-card">
      <AccountMeta row={row} zone={zone} all={all} />
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted-foreground">Followers</dt>
        <dd>
          <FollowersCell row={row} days={days} />
        </dd>
        {row.mergedStatus ? (
          <dd className="col-span-2">
            <StatusText status={row.mergedStatus} align="left" />
          </dd>
        ) : (
          METRICS.map((key) => (
            <div key={key} className="contents">
              <dt className="text-muted-foreground">{LABELS[key]}</dt>
              <dd>
                <CellValue cell={row.metrics[key]} />
              </dd>
            </div>
          ))
        )}
        <dt className="text-muted-foreground">Posts in window</dt>
        <dd className="text-right tabular-nums">{row.postsInWindow}</dd>
      </dl>
    </li>
  );
}

/** Lifetime views across readings; needs two readings. */
function Sparkline({ points }: { points: (number | null)[] }) {
  const values = points.filter((value): value is number => value !== null);
  if (values.length < 2) return <span className="text-[12px] text-muted-foreground">After 2 readings</span>;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1, max - min);
  const step = 80 / (values.length - 1);
  const path = values.map((value, index) => `${index === 0 ? "M" : "L"}${(index * step).toFixed(1)},${(22 - ((value - min) / span) * 20).toFixed(1)}`).join(" ");
  return (
    <svg viewBox="0 0 80 24" className="h-6 w-20 text-primary" aria-label="Lifetime views across readings">
      <path d={path} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function Tile({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-xl bg-card p-4 border border-border shadow-card sm:p-5">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-2 text-xl font-semibold tabular-nums sm:text-2xl">{value}</p>
      <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>
    </div>
  );
}
