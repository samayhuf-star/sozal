import Link from "next/link";

import { NetworkMark } from "@/components/network-mark";
import { StatsRefreshButton } from "@/components/stats-refresh-button";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { platformById } from "@/lib/platforms";
import { METRICS } from "@/lib/stats/notes";
import { brandStats, type AccountStatsRow } from "@/lib/stats/report";
import { formatInZone } from "@/lib/time";

export const dynamic = "force-dynamic";

const RANGES = [7, 28] as const;
const LABELS = { views: "Views", likes: "Likes", comments: "Comments", shares: "Shares" } as const;

function fmt(value: number | null) {
  return value === null ? "–" : value.toLocaleString("en-US");
}

function signed(value: number | null) {
  if (value === null) return null;
  return value > 0 ? `+${value.toLocaleString("en-US")}` : value.toLocaleString("en-US");
}

export default async function StatsPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const user = await requireUser();
  const { current } = await resolveWorkspace(user.id);
  if (!current) return null;
  const params = await searchParams;
  const days = params.range === "28" ? 28 : 7;
  const zone = current.workspace.timezone;
  const { rows, totals, followers, lastReading, topPosts } = await brandStats(current.workspaceId, days);
  const canRefresh = hasRole(current.role, "ADMIN");
  const gained = rows.some((row) => row.basis === "gained");
  const maxViews = Math.max(1, ...rows.map((row) => row.numbers.views ?? 0));

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-normal tracking-[-0.03em]">Stats</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Followers and post numbers for every account on {current.workspace.name}, read each Monday morning. Includes posts made outside Sozal.
            {lastReading ? ` Last read ${formatInZone(lastReading, zone)}.` : " Not read yet."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg p-0.5 ring-1 ring-foreground/10">
            {RANGES.map((range) => (
              <Link
                key={range}
                href={`/dashboard/stats?range=${range}`}
                className={`rounded-md px-3 py-1 text-[13px] ${range === days ? "bg-secondary font-medium" : "text-muted-foreground"}`}
              >
                {range} days
              </Link>
            ))}
          </div>
          {canRefresh ? <StatsRefreshButton /> : null}
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">
          Connect an account on the <Link className="underline" href="/dashboard/accounts">Accounts</Link> page to see its stats.
        </p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-5">
            <Tile label="Followers" value={fmt(followers)} hint="Where the network shares it" />
            {METRICS.map((key) => (
              <Tile key={key} label={LABELS[key]} value={fmt(totals[key])} hint={gained ? `Gained in ${days} days` : `On posts from the last ${days} days`} />
            ))}
          </div>

          <div className="rounded-2xl bg-card p-5 ring-1 ring-foreground/10">
            <h2 className="text-sm font-medium">Views by account, last {days} days</h2>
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
                  <span className="w-14 text-right tabular-nums text-muted-foreground">{fmt(row.numbers.views)}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="overflow-x-auto rounded-2xl ring-1 ring-foreground/10">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="text-left text-[12px] text-muted-foreground">
                <tr className="border-b border-border">
                  <th className="px-4 py-2.5 font-normal">Account</th>
                  <th className="px-3 py-2.5 text-right font-normal">Followers</th>
                  {METRICS.map((key) => (
                    <th key={key} className="px-3 py-2.5 text-right font-normal">{LABELS[key]}</th>
                  ))}
                  <th className="px-3 py-2.5 text-right font-normal">New posts</th>
                  <th className="px-4 py-2.5 font-normal">Trend</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((row) => (
                  <AccountRow key={row.accountId} row={row} days={days} zone={zone} />
                ))}
              </tbody>
            </table>
          </div>

          {topPosts.length > 0 ? (
            <div className="space-y-3">
              <h2 className="text-sm font-medium">Top posts, last {days} days</h2>
              <ul className="divide-y divide-border rounded-2xl ring-1 ring-foreground/10">
                {topPosts.map((post) => (
                  <li key={`${post.platform}-${post.id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                    <span className="flex min-w-0 items-center gap-2">
                      <NetworkMark platform={post.platform} size="sm" />
                      {post.url ? (
                        <a href={post.url} target="_blank" rel="noreferrer" className="truncate hover:underline">{post.caption || "Untitled post"}</a>
                      ) : (
                        <span className="truncate">{post.caption || "Untitled post"}</span>
                      )}
                    </span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {post.basis === "gained" ? "+" : ""}{post.value.toLocaleString("en-US")} views
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <p className="text-[12px] text-muted-foreground">
            {gained
              ? `Numbers are what each account gained since the reading ${days} days earlier.`
              : `There's no reading from ${days} days ago yet, so numbers are the totals of posts made in the last ${days} days. Growth shows from the second weekly reading.`}{" "}
            A dash means the network doesn&apos;t share that number with Sozal.
          </p>
        </>
      )}
    </div>
  );
}

function AccountRow({ row, days, zone }: { row: AccountStatsRow; days: number; zone: string }) {
  const change = signed(row.followersChange);
  return (
    <tr className="align-top">
      <td className="px-4 py-3">
        <div className="flex items-center gap-2">
          <NetworkMark platform={row.platform} size="sm" />
          <div className="min-w-0">
            <p className="truncate font-medium">@{row.username}</p>
            <p className="text-[12px] text-muted-foreground">
              {platformById(row.platform)?.label}
              {row.capturedAt ? ` · read ${formatInZone(row.capturedAt, zone, { hour: undefined, minute: undefined })}` : " · not read yet"}
            </p>
            {row.note ? <p className={`mt-1 max-w-xs text-[12px] ${row.status === "error" ? "text-destructive" : "text-muted-foreground"}`}>{row.note}</p> : null}
          </div>
        </div>
      </td>
      <td className="px-3 py-3 text-right tabular-nums">
        {fmt(row.followers)}
        {change ? <span className={`block text-[12px] ${row.followersChange! < 0 ? "text-destructive" : "text-muted-foreground"}`}>{change} in {days}d</span> : null}
      </td>
      {METRICS.map((key) => (
        <td key={key} className="px-3 py-3 text-right tabular-nums">{fmt(row.numbers[key])}</td>
      ))}
      <td className="px-3 py-3 text-right tabular-nums">{row.capturedAt ? row.newPosts : "–"}</td>
      <td className="px-4 py-3">
        <Sparkline points={row.trend.map((point) => point.views)} />
      </td>
    </tr>
  );
}

/** Lifetime views across readings; a flat line until there are two readings. */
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
    <div className="rounded-2xl bg-card p-5 ring-1 ring-foreground/10">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p>
      <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>
    </div>
  );
}
