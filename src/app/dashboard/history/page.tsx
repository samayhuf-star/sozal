import Link from "next/link";

import { retryPost } from "@/actions/posts";
import { StatusPill } from "@/components/status-pill";
import { SyncButton } from "@/components/sync-button";
import { Button } from "@/components/ui/button";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { PLATFORMS, platformById } from "@/lib/platforms";
import { formatInZone } from "@/lib/time";

export const dynamic = "force-dynamic";

const STATUSES = ["PUBLISHED", "PARTIAL", "FAILED", "PUBLISHING", "SCHEDULED", "DRAFT"] as const;
const PAGE = 50;

type Search = { brand?: string; status?: string; network?: string; page?: string };

const num = (value: number | null | undefined) => (value == null ? "–" : value.toLocaleString());

export default async function HistoryPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireUser();
  const { memberships, all, scope } = await resolveWorkspace(user.id);
  const params = await searchParams;
  const brands = new Map(memberships.map((member) => [member.workspaceId, member.workspace]));
  const roles = new Map(memberships.map((member) => [member.workspaceId, member.role]));

  const scopeIds = scope.map((member) => member.workspaceId);
  const brandIds = all && params.brand && scopeIds.includes(params.brand) ? [params.brand] : scopeIds;
  const status = STATUSES.find((value) => value === params.status);
  const network = PLATFORMS.find((platform) => platform.id === params.network)?.id;
  const page = Math.max(1, Number(params.page) || 1);

  const where = {
    workspaceId: { in: brandIds },
    // History is what already went out or was attempted; drafts only when asked for.
    status: status ? status : { in: ["PUBLISHED", "PARTIAL", "FAILED", "PUBLISHING"] as ("PUBLISHED" | "PARTIAL" | "FAILED" | "PUBLISHING")[] },
    ...(network ? { targets: { some: { socialAccount: { platform: network } } } } : {}),
  };

  const [posts, total, accounts, targetRows] = await Promise.all([
    prisma.post.findMany({
      where,
      include: { targets: { include: { socialAccount: true } } },
      orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { scheduledAt: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * PAGE,
      take: PAGE,
    }),
    prisma.post.count({ where }),
    prisma.socialAccount.findMany({ where: { workspaceId: { in: brandIds }, disconnectedAt: null }, orderBy: [{ platform: "asc" }, { username: "asc" }] }),
    prisma.postTarget.findMany({
      where: { post: { workspaceId: { in: brandIds } } },
      select: { socialAccountId: true, status: true, views: true, likes: true, comments: true, shares: true, post: { select: { publishedAt: true } } },
    }),
  ]);

  const perAccount = new Map<string, { published: number; failed: number; pending: number; views: number; likes: number; comments: number; shares: number; last: Date | null }>();
  for (const row of targetRows) {
    const entry = perAccount.get(row.socialAccountId) ?? { published: 0, failed: 0, pending: 0, views: 0, likes: 0, comments: 0, shares: 0, last: null };
    if (row.status === "PUBLISHED" || row.status === "REMINDED") entry.published += 1;
    else if (row.status === "FAILED") entry.failed += 1;
    else if (row.status === "PUBLISHING") entry.pending += 1;
    entry.views += row.views ?? 0;
    entry.likes += row.likes ?? 0;
    entry.comments += row.comments ?? 0;
    entry.shares += row.shares ?? 0;
    if (row.post.publishedAt && (!entry.last || row.post.publishedAt > entry.last)) entry.last = row.post.publishedAt;
    perAccount.set(row.socialAccountId, entry);
  }

  const query = (overrides: Partial<Search>) => {
    const merged = { brand: params.brand, status: params.status, network: params.network, ...overrides };
    const qs = new URLSearchParams(Object.entries(merged).filter(([, v]) => v) as [string, string][]);
    return `/dashboard/history${qs.size ? `?${qs}` : ""}`;
  };
  const pages = Math.max(1, Math.ceil(total / PAGE));

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-normal tracking-[-0.02em]">Post history</h1>
          <p className="text-sm text-muted-foreground">
            Every post across {scopeIds.length} brand{scopeIds.length === 1 ? "" : "s"}: where it went, whether each network accepted it, and its numbers.
          </p>
        </div>
        <SyncButton />
      </div>

      <section className="space-y-3">
        <h2 className="text-sm font-medium">Connected accounts</h2>
        <div className="overflow-x-auto rounded-2xl ring-1 ring-foreground/10">
          <table className="w-full text-left text-sm">
            <thead className="bg-secondary/50 text-xs text-muted-foreground">
              <tr>
                {["Network", "Account", "Brand", "Health", "Posted", "Failed", "Waiting", "Views", "Likes", "Comments", "Shares", "Last post"].map((head) => (
                  <th key={head} className="whitespace-nowrap px-3 py-3 font-medium">{head}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {accounts.length === 0 ? (
                <tr><td colSpan={12} className="p-6 text-muted-foreground">No connected accounts yet.</td></tr>
              ) : null}
              {accounts.map((account) => {
                const stat = perAccount.get(account.id);
                return (
                  <tr key={account.id} className="hover:bg-muted/40">
                    <td className="whitespace-nowrap px-3 py-2">{platformById(account.platform)?.label ?? account.platform}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-medium">@{account.username}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{brands.get(account.workspaceId)?.name}</td>
                    <td className="px-3 py-2"><StatusPill status={account.health} /></td>
                    <td className="px-3 py-2">{stat?.published ?? 0}</td>
                    <td className="px-3 py-2">{stat?.failed ? <span className="font-medium text-destructive">{stat.failed}</span> : 0}</td>
                    <td className="px-3 py-2">{stat?.pending ?? 0}</td>
                    <td className="px-3 py-2">{num(stat?.views)}</td>
                    <td className="px-3 py-2">{num(stat?.likes)}</td>
                    <td className="px-3 py-2">{num(stat?.comments)}</td>
                    <td className="px-3 py-2">{num(stat?.shares)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{stat?.last ? stat.last.toISOString().slice(0, 10) : "–"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        {all ? (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted-foreground">Brand</span>
            <FilterLink href={query({ brand: undefined, page: undefined })} active={!params.brand}>All</FilterLink>
            {scope.map((member) => (
              <FilterLink key={member.workspaceId} href={query({ brand: member.workspaceId, page: undefined })} active={params.brand === member.workspaceId}>{member.workspace.name}</FilterLink>
            ))}
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">Status</span>
          <FilterLink href={query({ status: undefined, page: undefined })} active={!status}>Sent or attempted</FilterLink>
          {STATUSES.map((value) => (
            <FilterLink key={value} href={query({ status: value, page: undefined })} active={status === value}>{value.toLowerCase()}</FilterLink>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">Network</span>
          <FilterLink href={query({ network: undefined, page: undefined })} active={!network}>All</FilterLink>
          {PLATFORMS.map((platform) => (
            <FilterLink key={platform.id} href={query({ network: platform.id, page: undefined })} active={network === platform.id}>{platform.label}</FilterLink>
          ))}
        </div>

        <p className="text-sm text-muted-foreground">{total} post{total === 1 ? "" : "s"}</p>

        {posts.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">No posts match these filters.</p>
        ) : null}

        <ul className="space-y-3">
          {posts.map((post) => {
            const zone = brands.get(post.workspaceId)?.timezone ?? "Asia/Kolkata";
            const when = post.publishedAt ?? post.scheduledAt;
            const canRetry = (post.status === "FAILED" || post.status === "PARTIAL") && hasRole(roles.get(post.workspaceId) ?? "VIEWER", "EDITOR");
            const sum = post.targets.reduce(
              (acc, t) => ({ views: acc.views + (t.views ?? 0), likes: acc.likes + (t.likes ?? 0), comments: acc.comments + (t.comments ?? 0), shares: acc.shares + (t.shares ?? 0) }),
              { views: 0, likes: 0, comments: 0, shares: 0 },
            );
            const ok = post.targets.filter((t) => t.status === "PUBLISHED" || t.status === "REMINDED").length;
            return (
              <li key={post.id} className="rounded-2xl bg-card p-4 ring-1 ring-foreground/10">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill status={post.status} />
                      <span className="text-xs text-muted-foreground">
                        {brands.get(post.workspaceId)?.name} · {when ? formatInZone(when, zone) : "no date"} · {ok}/{post.targets.length} networks
                      </span>
                    </div>
                    <Link href={`/dashboard/posts/${post.id}`} className="mt-2 block truncate text-sm font-medium hover:underline">
                      {post.title || post.caption.slice(0, 110) || "Untitled"}
                    </Link>
                    {post.failureReason && post.status !== "PUBLISHED" ? <p className="mt-1 text-xs text-destructive">{post.failureReason}</p> : null}
                  </div>
                  <div className="flex items-center gap-4 text-xs text-muted-foreground">
                    <span>{num(sum.views)} views</span>
                    <span>{num(sum.likes)} likes</span>
                    <span>{num(sum.comments)} comments</span>
                    <span>{num(sum.shares)} shares</span>
                    {canRetry ? (
                      <form action={async () => { "use server"; await retryPost(post.id); }}>
                        <Button type="submit" size="sm">Retry failed</Button>
                      </form>
                    ) : null}
                  </div>
                </div>
                <div className="mt-3 overflow-x-auto rounded-xl ring-1 ring-foreground/10">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-secondary/40 text-muted-foreground">
                      <tr>
                        {["Network", "Account", "Result", "Link", "Views", "Likes", "Comments", "Shares", "Stats updated"].map((head) => (
                          <th key={head} className="whitespace-nowrap px-3 py-2 font-medium">{head}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {post.targets.map((target) => (
                        <tr key={target.id}>
                          <td className="whitespace-nowrap px-3 py-2">{platformById(target.socialAccount.platform)?.label ?? target.socialAccount.platform}</td>
                          <td className="whitespace-nowrap px-3 py-2">@{target.socialAccount.username}</td>
                          <td className="px-3 py-2">
                            <StatusPill status={target.status} />
                            {target.failureReason ? <p className="mt-1 max-w-xs whitespace-normal text-destructive">{target.failureReason}</p> : null}
                          </td>
                          <td className="px-3 py-2">
                            {target.platformUrl ? (
                              <a href={target.platformUrl} target="_blank" rel="noreferrer" className="underline">Open post</a>
                            ) : "–"}
                          </td>
                          <td className="px-3 py-2">{num(target.views)}</td>
                          <td className="px-3 py-2">{num(target.likes)}</td>
                          <td className="px-3 py-2">{num(target.comments)}</td>
                          <td className="px-3 py-2">{num(target.shares)}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{target.metricsSyncedAt ? formatInZone(target.metricsSyncedAt, zone) : "–"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </li>
            );
          })}
        </ul>

        {pages > 1 ? (
          <div className="flex items-center justify-between text-sm">
            {page > 1 ? <Link className="underline" href={query({ page: String(page - 1) })}>Newer</Link> : <span />}
            <span className="text-muted-foreground">Page {page} of {pages}</span>
            {page < pages ? <Link className="underline" href={query({ page: String(page + 1) })}>Older</Link> : <span />}
          </div>
        ) : null}
      </section>
    </div>
  );
}

function FilterLink({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link href={href} className={`rounded-full px-2.5 py-1 capitalize ring-1 ring-foreground/10 ${active ? "bg-foreground text-background" : "hover:bg-secondary"}`}>
      {children}
    </Link>
  );
}
