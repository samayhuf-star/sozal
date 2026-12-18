import { formatBdt } from "@/lib/postforme/usage-core";
import { loadDbUsage, type DbUsage } from "@/lib/postforme/usage-db";
import { fetchLiveSnapshot } from "@/lib/postforme/usage";

import { RefreshButton } from "./refresh-button";

export const dynamic = "force-dynamic";

export default async function PostForMeUsagePage() {
  const now = new Date();
  const [live, dbResult] = await Promise.all([
    fetchLiveSnapshot(),
    loadDbUsage(now).then(
      (usage) => ({ usage, error: null as string | null }),
      () => ({ usage: null as DbUsage | null, error: "Could not read Sozal database usage." }),
    ),
  ]);
  const db = dbResult.usage;
  const platforms = live.accounts ? Object.entries(live.accounts.byPlatform).sort((a, b) => b[1] - a[1]) : [];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">Post for Me usage</h1>
          <p className="mt-1 text-sm text-muted-foreground">Last refreshed {formatBdt(now)}. Read-only. Day and month boundaries use Asia/Dhaka (BDT).</p>
        </div>
        <RefreshButton />
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Live Post for Me snapshot</h2>
        <div
          className={`rounded-xl border p-4 text-sm shadow-card ${live.reachable ? "border-border bg-card" : "border-red-300 bg-red-50 text-red-800"}`}
        >
          <p className="font-medium">API: {live.reachable ? "reachable" : live.stale ? "unreachable (showing last good snapshot)" : "unreachable"}</p>
          {live.error ? <p className="mt-1">{live.error}</p> : null}
          <p className="mt-1 text-muted-foreground">Fetched {formatBdt(new Date(live.fetchedAt))}</p>
        </div>
        {live.accounts && live.posts ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Accounts (total)" value={live.accounts.total} />
              <Stat label="Connected" value={live.accounts.connected} />
              <Stat label="Disconnected" value={live.accounts.disconnected} />
              <Stat label="Posts on project (all-time)" value={live.posts.total} />
              <Stat label="Posts created today (BDT)" value={live.posts.today} />
              <Stat label="Posts last 7 days" value={live.posts.last7d} />
              <Stat label="Posts this month (BDT)" value={live.posts.month} />
              <RateCard rate={live.rateLimit} />
            </div>
            <div className="rounded-xl border border-border bg-card p-5 shadow-card">
              <p className="text-sm text-muted-foreground">Accounts by platform</p>
              {platforms.length === 0 ? (
                <p className="mt-2 text-sm">None.</p>
              ) : (
                <ul className="mt-2 flex flex-wrap gap-2 text-sm">
                  {platforms.map(([platform, count]) => (
                    <li key={platform} className="rounded-full border border-border px-3 py-1 tabular-nums">
                      {platform}: {count}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        ) : null}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Sozal DB usage</h2>
        {!db ? (
          <p className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800">{dbResult.error}</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              Job runs are recorded background runs, not exact Post for Me API calls. Connected accounts in Sozal: {db.connectedAccounts}.
            </p>
            <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-card">
              <table className="w-full min-w-[820px] text-sm">
                <thead className="text-left text-muted-foreground">
                  <tr>
                    <Th>Window</Th>
                    <Th right>Posts published</Th>
                    <Th right>Failed (incl. partial)</Th>
                    <Th right>Scheduled</Th>
                    <Th right>Targets published</Th>
                    <Th right>Targets failed</Th>
                    <Th right>Targets pending</Th>
                    <Th right>Handed to PFM</Th>
                    <Th right>Job runs: stats</Th>
                    <Th right>account</Th>
                    <Th right>results</Th>
                    <Th right>publish</Th>
                  </tr>
                </thead>
                <tbody>
                  {db.windows.map((w) => (
                    <tr key={w.label} className="border-t border-border tabular-nums">
                      <td className="px-3 py-2 font-medium">{w.label}</td>
                      <Td>{w.postsPublished}</Td>
                      <Td>{w.postsFailed}</Td>
                      <Td>{w.postsScheduled}</Td>
                      <Td>{w.targetsPublished}</Td>
                      <Td>{w.targetsFailed}</Td>
                      <Td>{w.targetsPending}</Td>
                      <Td>{w.handedToPfm}</Td>
                      <Td>{w.jobRuns["stats-sync"]}</Td>
                      <Td>{w.jobRuns["account-sync"]}</Td>
                      <Td>{w.jobRuns["publish-results-sync"]}</Td>
                      <Td>{w.jobRuns["publish-post"]}</Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted-foreground">
              Published counts use the publish time, failed counts use the last update, scheduled and pending counts use the creation time. Job-run columns are stats-sync, account-sync, publish-results-sync and publish-post.
            </p>

            <h3 className="pt-2 text-base font-semibold">Per brand</h3>
            <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-card">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="text-left text-muted-foreground">
                  <tr>
                    <Th>Brand</Th>
                    <Th right>Connected accounts</Th>
                    <Th right>Published this month</Th>
                    <Th right>Published 30d</Th>
                    <Th right>Failed 30d</Th>
                    <Th>Last activity</Th>
                  </tr>
                </thead>
                <tbody>
                  {db.brands.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-3 py-3 text-muted-foreground">No brands.</td>
                    </tr>
                  ) : (
                    db.brands.map((b) => (
                      <tr key={b.id} className="border-t border-border tabular-nums">
                        <td className="px-3 py-2 font-medium">{b.name}</td>
                        <Td>{b.connectedAccounts}</Td>
                        <Td>{b.publishedThisMonth}</Td>
                        <Td>{b.published30d}</Td>
                        <Td>{b.failed30d}</Td>
                        <td className="px-3 py-2">{b.lastActivity ? formatBdt(b.lastActivity) : "none"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <h3 className="pt-2 text-base font-semibold">Recent sync and publish errors</h3>
            <div className="rounded-xl border border-border bg-card p-4 shadow-card">
              {db.errors.length === 0 ? (
                <p className="text-sm text-muted-foreground">No recent errors.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {db.errors.map((e, i) => (
                    <li key={i} className="break-words">
                      <span className="text-muted-foreground">{formatBdt(e.at)} · {e.source}</span>
                      <br />
                      {e.message || "(no message)"}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Plan, quota &amp; balance</h2>
        <div className="rounded-xl border border-border bg-card p-5 text-sm shadow-card">
          <p>Post for Me&apos;s API does not expose plan quota, remaining balance or dollar balance.</p>
          <p className="mt-2">
            <a href="https://app.postforme.dev" target="_blank" rel="noopener" className="font-medium underline">
              Open the Post for Me dashboard
            </a>{" "}
            to check them.
          </p>
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl bg-card p-5 border border-border shadow-card">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold tracking-[-0.02em] tabular-nums">{value.toLocaleString("en-US")}</p>
    </div>
  );
}

function RateCard({ rate }: { rate: { limit: number | null; remaining: number | null; reset: string | null } | null }) {
  return (
    <div className="rounded-xl bg-card p-5 border border-border shadow-card">
      <p className="text-sm text-muted-foreground">Rate limit (per-second throttle, not plan quota)</p>
      <p className="mt-2 text-sm tabular-nums">
        {rate
          ? `limit ${rate.limit ?? "?"} · remaining ${rate.remaining ?? "?"} · reset ${rate.reset ?? "?"}`
          : "Not reported"}
      </p>
    </div>
  );
}

function Th({ children, right }: { children: React.ReactNode; right?: boolean }) {
  return <th className={`px-3 py-2 font-medium ${right ? "text-right" : ""}`}>{children}</th>;
}

function Td({ children }: { children: React.ReactNode }) {
  return <td className="px-3 py-2 text-right">{children}</td>;
}
