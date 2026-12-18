import Link from "next/link";
import { BarChart3 } from "lucide-react";

import { DateRangePicker } from "@/components/date-range-picker";
import { EmptyState } from "@/components/empty-state";
import { InlineError } from "@/components/inline-error";
import { NetworkMark } from "@/components/network-mark";
import { StatsRefreshButton } from "@/components/stats-refresh-button";
import { addNumber, collectPosts, emptyNumbers, latestReadings, postsInRange, scopeAccounts, type AnalyticsPost } from "@/lib/analytics";
import { broaderRangeHint, emptyPeriodLabel, mergeHistory, NO_HISTORY, postHistoryByAccount } from "@/lib/stats/period-label";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { rangeQuery, resolveDateRange } from "@/lib/date-range";
import { load } from "@/lib/load";
import { platformById } from "@/lib/platforms";
import { METRICS } from "@/lib/stats/notes";
import { formatInZone } from "@/lib/time";
import { aggregateViewsLabel, viewsLabelKind, VIEWS_LABEL_TEXT } from "@/lib/views-label";

export const dynamic = "force-dynamic";

const SORTS = ["views", "likes", "comments", "shares", "date"] as const;
type Sort = (typeof SORTS)[number];
const LABELS = { views: "Views", likes: "Likes", comments: "Comments", shares: "Shares" } as const;
const MAX_ROWS = 500;

const num = (value: number | null) => (value === null ? "n/a" : value.toLocaleString("en-US"));

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ range?: string; from?: string; to?: string; sort?: string }> }) {
  const user = await requireUser();
  const { current, all, scope } = await resolveWorkspace(user.id);
  if (!current) return null;
  const params = await searchParams;
  const zone = current.workspace.timezone;
  const range = resolveDateRange(params, zone);
  const sort: Sort = (SORTS as readonly string[]).includes(params.sort ?? "") ? (params.sort as Sort) : "views";
  const workspaceIds = scope.map((member) => member.workspaceId);
  const brands = new Map(scope.map((member) => [member.workspaceId, member.workspace.name]));
  const canSync = scope.some((member) => hasRole(member.role, "ADMIN"));
  const selfHref = `/dashboard/analytics?${rangeQuery(range, { sort })}`;

  const loaded = await load("analytics", async () => {
    const accounts = await scopeAccounts(workspaceIds);
    const latest = await latestReadings(accounts.map((account) => account.id));
    const collected = await collectPosts(accounts, latest.ok);
    const posts = postsInRange(collected, range);
    const histories = postHistoryByAccount(collected);
    const wider = (["30d", "90d"] as const).map((key) => ({ ...resolveDateRange({ range: key }, range.timeZone), key }));
    const broaderRange = posts.length === 0 ? broaderRangeHint({ currentKey: range.key, currentDays: range.days, ranges: wider, postDates: collected.map((post) => post.postedAt) }) : null;
    const lastSynced = [...latest.any.values()].reduce<Date | null>((last, row) => (!last || row.capturedAt > last ? row.capturedAt : last), null);
    return { accounts, posts, histories, broaderRange, lastSynced, latestOk: new Set(latest.ok.keys()), latestAny: new Map(latest.any) };
  });

  const header = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">Analytics</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Views, likes, comments and shares for posts made in this window on {all ? "every brand" : current.workspace.name}: posts sent from Sozal and posts made directly on the networks. Numbers are lifetime totals as each network reported them.
          </p>
        </div>
        {canSync ? <StatsRefreshButton label="Sync now" /> : null}
      </div>
      <DateRangePicker range={range} basePath="/dashboard/analytics" extra={{ sort }} />
    </div>
  );

  if (!loaded.ok) {
    return (
      <div className="space-y-6">
        {header}
        <InlineError title="Couldn't load analytics." message={loaded.message} hint={loaded.hint} reference={loaded.reference} retryHref={selfHref} />
      </div>
    );
  }

  const { accounts, posts, histories, broaderRange, lastSynced, latestOk, latestAny } = loaded.data;
  const emptyLabelFor = (history: Parameters<typeof emptyPeriodLabel>[0]["history"]) => emptyPeriodLabel({ from: range.from, to: range.to, start: range.start, timeZone: range.timeZone, history });
  const syncedText = lastSynced ? `Stats last synced ${formatInZone(lastSynced, zone)}.` : "Stats haven't been synced yet.";

  if (accounts.length === 0 || posts.length === 0) {
    return (
      <div className="space-y-6">
        {header}
        <EmptyState
          icon={BarChart3}
          title={accounts.length === 0 ? "No connected accounts" : emptyLabelFor(mergeHistory(accounts.map((account) => histories.get(account.id) ?? NO_HISTORY)))}
          description={accounts.length === 0 ? "Connect an account to see numbers for its posts." : `${syncedText} Stats sync daily at 8:30 AM BDT. Try a longer range, or sync to read the latest posts.`}
          action={accounts.length === 0 ? { label: "Connect an account", href: "/dashboard/accounts" } : canSync ? <StatsRefreshButton label="Sync now" variant="default" /> : undefined}
          secondaryAction={
            accounts.length > 0 && range.key !== "90d"
              ? broaderRange === "30d"
                ? { label: "Show last 30 days", href: `/dashboard/analytics?${rangeQuery({ key: "30d" }, { sort })}` }
                : { label: "Show last 90 days", href: `/dashboard/analytics?${rangeQuery({ key: "90d" }, { sort })}` }
              : undefined
          }
        />
      </div>
    );
  }

  const totals = emptyNumbers();
  for (const post of posts) for (const key of METRICS) addNumber(totals, key, post[key]);
  // Why views are empty: every post is on an account whose latest reading failed / never ran / doesn't carry views.
  const readFailedFor = new Set([...latestAny.entries()].filter(([, row]) => row.status === "error").map(([id]) => id));
  const viewsMissing = aggregateViewsLabel(
    [...new Set(posts.map((post) => post.accountId))].map((accountId) =>
      viewsLabelKind({ views: null, hasReading: latestOk.has(accountId), readFailed: readFailedFor.has(accountId), postsInWindow: 1 }),
    ),
  ) ?? "not_shared";
  const viewsBy = new Map(accounts.map((account) => [account.id, 0]));
  for (const post of posts) viewsBy.set(post.accountId, (viewsBy.get(post.accountId) ?? 0) + (post.views ?? 0));
  const bars = accounts
    .map((account) => {
      const mine = posts.filter((post) => post.accountId === account.id);
      const kind = viewsLabelKind({ views: mine.some((post) => post.views !== null) ? 1 : null, hasReading: latestOk.has(account.id), readFailed: readFailedFor.has(account.id), postsInWindow: mine.length });
      return { account, views: viewsBy.get(account.id) ?? 0, count: mine.length, missing: kind === "value" ? null : kind === "no_posts" ? emptyLabelFor(histories.get(account.id) ?? NO_HISTORY) : VIEWS_LABEL_TEXT[kind] };
    })
    .sort((a, b) => b.views - a.views);
  const max = Math.max(1, ...bars.map((bar) => bar.views));

  const sorted = [...posts].sort((a, b) =>
    sort === "date" ? (b.postedAt?.getTime() ?? 0) - (a.postedAt?.getTime() ?? 0) : (b[sort] ?? -1) - (a[sort] ?? -1),
  );
  const external = posts.filter((post) => post.source === "external").length;
  const sortHref = (key: Sort) => `/dashboard/analytics?${rangeQuery(range, { sort: key })}`;

  return (
    <div className="space-y-8">
      {header}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {METRICS.map((key) => (
          <div key={key} className="rounded-xl bg-card p-4 border border-border shadow-card sm:p-5">
            <p className="text-sm text-muted-foreground">{LABELS[key]}</p>
            <p className="mt-2 text-xl font-semibold tabular-nums sm:text-2xl">{totals[key] === null ? (key === "views" ? VIEWS_LABEL_TEXT[viewsMissing] : "Not shared") : totals[key]!.toLocaleString("en-US")}</p>
          </div>
        ))}
      </div>
      <p className="-mt-5 text-[12px] text-muted-foreground">
        {posts.length} post{posts.length === 1 ? "" : "s"} in {range.label.toLowerCase()} ({posts.length - external} from Sozal, {external} posted outside Sozal). {syncedText}
      </p>

      <div className="rounded-xl bg-card p-5 border border-border shadow-card">
        <h2 className="text-sm font-medium">Views by account</h2>
        <ul className="mt-4 space-y-2.5">
          {bars.map(({ account, views, missing }) => (
            <li key={account.id} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 text-[13px]">
              <span className="flex min-w-0 items-center gap-2">
                <NetworkMark platform={account.platform} size="sm" />
                <span className="truncate">
                  @{account.username}
                  {all ? <span className="text-muted-foreground"> · {brands.get(account.workspaceId)}</span> : null}
                </span>
              </span>
              <span className="h-2.5 rounded-full bg-secondary">
                <span className="block h-full rounded-full bg-primary/80" style={{ width: `${Math.round((views / max) * 100)}%` }} />
              </span>
              <span className="w-44 text-right text-[12px] leading-snug text-muted-foreground tabular-nums">{missing ?? views.toLocaleString("en-US")}</span>
            </li>
          ))}
        </ul>
      </div>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium">Posts</h2>
          <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
            <span className="text-muted-foreground">Sort by</span>
            {SORTS.map((key) => (
              <Link key={key} href={sortHref(key)} className={`rounded-full px-2.5 py-1 capitalize ${sort === key ? "bg-brand-50 text-brand-700 ring-1 ring-brand-300 ring-inset" : "bg-secondary text-muted-foreground"}`}>
                {key}
              </Link>
            ))}
          </div>
        </div>

        <ul className="space-y-3 md:hidden">
          {sorted.slice(0, MAX_ROWS).map((post) => (
            <li key={post.key} className="rounded-xl bg-card p-4 border border-border shadow-card">
              <PostHead post={post} brand={all ? brands.get(post.workspaceId) : undefined} zone={zone} />
              <dl className="mt-3 grid grid-cols-4 gap-2 text-center text-[12px]">
                {METRICS.map((key) => (
                  <div key={key}>
                    <dt className="text-muted-foreground">{LABELS[key]}</dt>
                    <dd className="font-medium tabular-nums">{num(post[key])}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>

        <div className="hidden rounded-xl border border-border bg-card shadow-card md:block">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-muted text-left text-[12px] text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-4 py-2.5 font-normal">Post</th>
                <th className="px-3 py-2.5 font-normal">Date</th>
                {METRICS.map((key) => (
                  <th key={key} className="px-3 py-2.5 text-right font-normal">
                    <Link href={sortHref(key)} className={sort === key ? "font-medium text-foreground" : "hover:text-foreground"}>
                      {LABELS[key]}
                      {sort === key ? " ↓" : ""}
                    </Link>
                  </th>
                ))}
                <th className="px-4 py-2.5 font-normal">Link</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-divider">
              {sorted.slice(0, MAX_ROWS).map((post) => (
                <tr key={post.key} className="align-top">
                  <td className="max-w-sm px-4 py-3">
                    <PostHead post={post} brand={all ? brands.get(post.workspaceId) : undefined} zone={zone} hideDate />
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">{post.postedAt ? formatInZone(post.postedAt, zone) : "Date unknown"}</td>
                  {METRICS.map((key) => (
                    <td key={key} className="px-3 py-3 text-right tabular-nums">{num(post[key])}</td>
                  ))}
                  <td className="px-4 py-3">
                    {post.url ? (
                      <a href={post.url} target="_blank" rel="noreferrer" className="underline">Open</a>
                    ) : post.postId ? (
                      <Link href={`/dashboard/posts/${post.postId}`} className="underline">In Sozal</Link>
                    ) : (
                      <span className="text-muted-foreground">No link shared</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
        {sorted.length > MAX_ROWS ? <p className="text-[12px] text-muted-foreground">Showing the top {MAX_ROWS} of {sorted.length} posts. Narrow the range to see the rest.</p> : null}
        <p className="text-[12px] text-muted-foreground">&quot;n/a&quot; means the network doesn&apos;t share that number through Post for Me (see Stats for why).</p>
      </section>
    </div>
  );
}

function PostHead({ post, brand, zone, hideDate }: { post: AnalyticsPost; brand?: string; zone: string; hideDate?: boolean }) {
  const caption = post.caption || "Untitled post";
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2">
        <NetworkMark platform={post.platform} size="sm" />
        <span className="truncate text-[12px] text-muted-foreground">
          {platformById(post.platform)?.label ?? post.platform} · @{post.username}
          {brand ? ` · ${brand}` : ""}
          {!hideDate ? ` · ${post.postedAt ? formatInZone(post.postedAt, zone) : "date unknown"}` : ""}
        </span>
      </div>
      {post.postId ? (
        <Link href={`/dashboard/posts/${post.postId}`} className="mt-1 line-clamp-2 block font-medium hover:underline">{caption}</Link>
      ) : post.url ? (
        <a href={post.url} target="_blank" rel="noreferrer" className="mt-1 line-clamp-2 block font-medium hover:underline">{caption}</a>
      ) : (
        <p className="mt-1 line-clamp-2 font-medium">{caption}</p>
      )}
      <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] ${post.source === "sozal" ? "bg-secondary" : "border border-border text-muted-foreground"}`}>
        {post.source === "sozal" ? "Sent from Sozal" : "Posted outside Sozal"}
      </span>
    </div>
  );
}
