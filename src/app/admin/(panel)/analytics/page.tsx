import Link from "next/link";

import { BarChart, LineChart } from "@/components/admin-charts";
import { AdminSyncButton } from "@/components/admin-sync-button";
import { Button } from "@/components/ui/button";
import { getAdminAnalytics, parseFilters, RANGES } from "@/lib/admin-analytics";
import { PLATFORMS, platformById } from "@/lib/platforms";

const selectClass = "h-11 rounded-full border border-input bg-card px-3 text-sm";
/** Orange-led chart palette: orange primary series, navy / amber / green for the series it shares a chart with. */
const COLORS = { views: "#FF5A1F", likes: "#FF5A1F", comments: "#0A2540", shares: "#F59E0B", followers: "#FF5A1F", signups: "#0A2540", posts: "#FF5A1F" };

const num = (value: number | null | undefined) => (value === null || value === undefined ? "–" : value.toLocaleString());
const pct = (value: number | null) => (value === null ? "–" : `${(value * 100).toFixed(1)}%`);
const signed = (value: number | null) => (value === null ? "–" : `${value > 0 ? "+" : ""}${value.toLocaleString()}`);

export default async function AdminAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string; platform?: string; workspace?: string }>;
}) {
  const params = await searchParams;
  const filters = parseFilters(params);
  const data = await getAdminAnalytics(filters);
  const { kpis, series } = data;

  const exportQuery = new URLSearchParams({ days: String(filters.days) });
  if (filters.platform) exportQuery.set("platform", filters.platform);
  if (filters.workspaceId) exportQuery.set("workspace", filters.workspaceId);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">Analytics</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {data.range.from} to {data.range.to}. Numbers are what the networks reported; blank means not reported.
          </p>
        </div>
        <AdminSyncButton />
      </div>

      <form className="flex flex-wrap items-center gap-2" action="/admin/analytics">
        <select name="days" defaultValue={String(filters.days)} className={selectClass} aria-label="Date range">
          {RANGES.map((days) => (
            <option key={days} value={days}>Last {days} days</option>
          ))}
        </select>
        <select name="platform" defaultValue={filters.platform ?? ""} className={selectClass} aria-label="Platform">
          <option value="">All platforms</option>
          {PLATFORMS.map((platform) => (
            <option key={platform.id} value={platform.id}>{platform.label}</option>
          ))}
        </select>
        <select name="workspace" defaultValue={filters.workspaceId ?? ""} className={selectClass} aria-label="Brand">
          <option value="">All brands</option>
          {data.workspaces.map((workspace) => (
            <option key={workspace.id} value={workspace.id}>{workspace.name}</option>
          ))}
        </select>
        <Button type="submit" variant="outline">Apply</Button>
        <Button asChild variant="outline">
          <a href={`/admin/analytics/export?${exportQuery.toString()}`}>Export CSV</a>
        </Button>
      </form>

      <section className="space-y-3">
        <h2 className="text-sm font-medium text-muted-foreground">Audience</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Followers" value={num(kpis.followers)} hint={kpis.followersChange === null ? "Not reported yet" : `${signed(kpis.followersChange)} in range`} />
          <Stat label="Connected accounts" value={num(kpis.accounts)} />
          <Stat label="Users" value={num(kpis.users)} hint={`${signed(kpis.newUsers)} new in range`} />
          <Stat label="Brands" value={num(kpis.workspaces)} hint={`${num(kpis.activeSubscriptions)} active subscriptions`} />
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-medium text-muted-foreground">Engagement on posts published in range</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Stat label="Views" value={num(kpis.views)} />
          <Stat label="Likes" value={num(kpis.likes)} />
          <Stat label="Comments" value={num(kpis.comments)} />
          <Stat label="Shares" value={num(kpis.shares)} />
          <Stat label="Engagement rate" value={pct(kpis.engagement)} hint="(likes + comments + shares) / views" />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="Published" value={num(kpis.postsPublished)} hint={`${num(kpis.measuredPosts)} with network metrics`} />
          <Stat label="Scheduled" value={num(kpis.postsScheduled)} />
          <Stat label="Failed or partial" value={num(kpis.postsFailed)} />
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <LineChart
          title="Followers"
          days={series.days}
          series={[{ label: "Followers", values: series.followers, color: COLORS.followers }]}
        />
        <LineChart
          title="Engagement per publish day"
          days={series.days}
          series={[
            { label: "Likes", values: series.likes, color: COLORS.likes },
            { label: "Comments", values: series.comments, color: COLORS.comments },
            { label: "Shares", values: series.shares, color: COLORS.shares },
          ]}
        />
        <LineChart title="Views per publish day" days={series.days} series={[{ label: "Views", values: series.views, color: COLORS.views }]} />
        <BarChart title="Posts published" days={series.days} values={series.posts} color={COLORS.posts} />
        <BarChart title="New users" days={series.days} values={series.signups} color={COLORS.signups} />
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-medium">By platform</h2>
        <DataTable
          empty="No connected accounts or published posts yet."
          head={["Platform", "Accounts", "Followers", "Posts", "Views", "Likes", "Comments", "Shares", "Engagement"]}
          rows={data.platforms.map((row) => [row.label, num(row.accounts), num(row.followers), num(row.posts), num(row.views), num(row.likes), num(row.comments), num(row.shares), pct(row.engagement)])}
        />
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-medium">Top posts</h2>
        <DataTable
          empty="No published posts in this range."
          head={["Post", "Brand", "Account", "Views", "Likes", "Comments", "Shares"]}
          rows={data.topPosts.map((post) => [
            <Link key={post.id} href={`/dashboard/posts/${post.id}`} className="hover:underline">{post.caption}</Link>,
            post.brand,
            `${platformById(post.platform)?.label ?? post.platform} @${post.username}`,
            num(post.views),
            num(post.likes),
            num(post.comments),
            num(post.shares),
          ])}
        />
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-medium">Top brands</h2>
        <DataTable
          empty="No published posts in this range."
          head={["Brand", "Posts", "Views", "Likes", "Comments", "Shares", "Engagement"]}
          rows={data.brands.map((row) => [
            <Link key={row.id} href={`/admin/workspaces/${row.id}`} className="hover:underline">{row.name}</Link>,
            num(row.posts), num(row.views), num(row.likes), num(row.comments), num(row.shares), pct(row.engagement),
          ])}
        />
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-medium">Accounts</h2>
        <DataTable
          empty="No connected accounts."
          head={["Account", "Brand", "Health", "Followers", "Change", "Following"]}
          rows={data.accounts.map((row) => [
            `${platformById(row.platform)?.label ?? row.platform} @${row.username}`,
            row.brand,
            row.health.toLowerCase(),
            num(row.followers),
            signed(row.change),
            num(row.following),
          ])}
        />
      </section>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl bg-card p-5 border border-border shadow-card">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold tracking-[-0.02em] tabular-nums">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function DataTable({ head, rows, empty }: { head: string[]; rows: React.ReactNode[][]; empty: string }) {
  if (rows.length === 0) return <p className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="rounded-xl border border-border bg-card shadow-card">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
        <thead className="bg-muted">
          <tr className="border-b border-border text-left text-muted-foreground">
            {head.map((label, i) => (
              <th key={label} className={`px-4 py-3 font-normal ${i > 2 ? "text-right" : ""}`}>{label}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-divider">
          {rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, i) => (
                <td key={i} className={`px-4 py-3 ${i > 2 ? "text-right tabular-nums" : ""}`}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}
