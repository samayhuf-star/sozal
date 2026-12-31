import Link from "next/link";
import { currentProblem, shownHealth } from "@/lib/account-health";
import { History } from "lucide-react";

import { retryPost } from "@/actions/posts";
import { EmptyState } from "@/components/empty-state";
import { InlineError } from "@/components/inline-error";
import { ScopedEmptyState, upcomingOnOtherBrands } from "@/components/queue-empty";
import { PostRating } from "@/components/post-rating";
import { PlatformBadge, PlatformBadges } from "@/components/platform-badge";
import { StatusPill } from "@/components/status-pill";
import { VideoPreviewButton } from "@/components/video-preview";
import { SyncButton } from "@/components/sync-button";
import { Button } from "@/components/ui/button";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { load } from "@/lib/load";
import { PLATFORMS, platformById } from "@/lib/platforms";
import { formatInZone } from "@/lib/time";
import { METRIC_GAP_REASON } from "@/lib/stats/notes";

export const metadata = { title: "Post history" };

export const dynamic = "force-dynamic";

const STATUSES = ["PUBLISHED", "PARTIAL", "FAILED", "PUBLISHING", "SCHEDULED", "DRAFT"] as const;
const PAGE = 50;

type Search = { brand?: string; status?: string; network?: string; page?: string };

const num = (value: number | null | undefined) => (value == null ? "0" : value.toLocaleString());

/** Render a metric value or a dash if the account has no published rows with this metric. */
const metricValue = (value: number | null | undefined, hasValue: boolean) => {
  if (hasValue) return value == null ? "0" : value.toLocaleString();
  return null;
};

/** A target's metric: explains a missing number instead of showing a dash. */
function metric(value: number | null | undefined, status: string, syncedAt?: Date | null) {
  if (value != null) return value.toLocaleString();
  if (status === "PUBLISHED") {
    return syncedAt ? (
      <span className="text-muted-foreground" title="Stats were read for this post, but the network didn't share this number through Post for Me.">Platform doesn&apos;t share</span>
    ) : (
      <span className="text-muted-foreground" title="Stats haven't been read for this post yet.">Not synced yet</span>
    );
  }
  return <span className="text-muted-foreground" title="Numbers arrive after the post goes out.">After posting</span>;
}

export default async function HistoryPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireUser();
  const { memberships, all, scope, current } = await resolveWorkspace(user.id);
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

  const loaded = await load("post history", () => Promise.all([
    prisma.post.findMany({
      where,
      include: { targets: { include: { socialAccount: true } }, media: { include: { mediaAsset: true }, orderBy: { sortOrder: "asc" } } },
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
  ]));

  const query = (overrides: Partial<Search>) => {
    const merged = { brand: params.brand, status: params.status, network: params.network, ...overrides };
    const qs = new URLSearchParams(Object.entries(merged).filter(([, v]) => v) as [string, string][]);
    return `/dashboard/history${qs.size ? `?${qs}` : ""}`;
  };

  if (!loaded.ok) {
    return (
      <div className="space-y-6">
        <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Post history</h1>
        <InlineError title="Couldn't load post history" message={loaded.message} hint={loaded.hint ?? "Try again in a moment."} reference={loaded.reference} retryHref={query({})} />
      </div>
    );
  }
  const [posts, total, accounts, targetRows] = loaded.data;
  const filtered = Boolean(params.status || params.network || params.brand);
  const otherCount = total === 0 && !filtered && !all ? await upcomingOnOtherBrands(memberships.map((member) => member.workspaceId), scopeIds) : 0;

  const perAccount = new Map<string, { published: number; failed: number; pending: number; views: number; likes: number; comments: number; shares: number; hasViews: boolean; hasLikes: boolean; hasComments: boolean; hasShares: boolean; last: Date | null }>();
  for (const row of targetRows) {
    const entry = perAccount.get(row.socialAccountId) ?? { 
      published: 0, failed: 0, pending: 0, views: 0, likes: 0, comments: 0, shares: 0, 
      hasViews: false, hasLikes: false, hasComments: false, hasShares: false, last: null 
    };
    const isPublishedOrReminded = row.status === "PUBLISHED" || row.status === "REMINDED";
    if (isPublishedOrReminded) entry.published += 1;
    else if (row.status === "FAILED") entry.failed += 1;
    else if (row.status === "PUBLISHING") entry.pending += 1;
    if (isPublishedOrReminded) {
      if (row.views != null) entry.hasViews = true;
      if (row.likes != null) entry.hasLikes = true;
      if (row.comments != null) entry.hasComments = true;
      if (row.shares != null) entry.hasShares = true;
    }
    entry.views += row.views ?? 0;
    entry.likes += row.likes ?? 0;
    entry.comments += row.comments ?? 0;
    entry.shares += row.shares ?? 0;
    if (row.post.publishedAt && (!entry.last || row.post.publishedAt > entry.last)) entry.last = row.post.publishedAt;
    perAccount.set(row.socialAccountId, entry);
  }

  const pages = Math.max(1, Math.ceil(total / PAGE));

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Post history</h1>
          <p className="text-sm text-muted-foreground">
            Every post across {scopeIds.length} brand{scopeIds.length === 1 ? "" : "s"}: where it went, whether each network accepted it, and its numbers.
          </p>
        </div>
        <SyncButton />
      </div>

      <section className="space-y-3">
        <h2 className="text-sm font-medium">Connected accounts</h2>
        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr>
                {["Network", "Account", "Brand", "Health", "Posted", "Failed", "Waiting", "Views", "Likes", "Comments", "Shares", "Last post"].map((head) => (
                  <th key={head} className="whitespace-nowrap px-2.5 py-2.5 font-medium last:pr-4">{head}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-divider">
              {accounts.length === 0 ? (
                <tr>
                  <td colSpan={12} className="p-6 text-muted-foreground">
                    No connected accounts yet. <Link className="underline" href="/dashboard/accounts">Connect an account</Link> to start posting.
                  </td>
                </tr>
              ) : null}
              {accounts.map((account) => {
                const stat = perAccount.get(account.id);
                return (
                  <tr key={account.id} className="hover:bg-muted/40">
                    <td className="whitespace-nowrap px-3 py-2">{platformById(account.platform)?.label ?? account.platform}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-medium">@{account.username}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{brands.get(account.workspaceId)?.name}</td>
                    <td className="px-3 py-2"><StatusPill status={shownHealth(account)} label={shownHealth(account) === "HEALTHY" ? "Connected" : currentProblem(account) === "locked" ? "Locked by the network" : shownHealth(account) === "RECONNECT" ? "Reconnect needed" : undefined} /></td>
                    <td className="px-3 py-2">{stat?.published ?? 0}</td>
                    <td className="px-3 py-2">{stat?.failed ? <span className="font-medium text-destructive">{stat.failed}</span> : 0}</td>
                    <td className="px-3 py-2">{stat?.pending ?? 0}</td>
                    <td className="px-3 py-2">
                      {metricValue(stat?.views, (stat?.hasViews ?? false) || !stat?.published) ?? (
                        <span className="text-muted-foreground" title={METRIC_GAP_REASON[account.platform] ?? "Platform doesn't share stats"}>—</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {metricValue(stat?.likes, (stat?.hasLikes ?? false) || !stat?.published) ?? (
                        <span className="text-muted-foreground" title={METRIC_GAP_REASON[account.platform] ?? "Platform doesn't share stats"}>—</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {metricValue(stat?.comments, (stat?.hasComments ?? false) || !stat?.published) ?? (
                        <span className="text-muted-foreground" title={METRIC_GAP_REASON[account.platform] ?? "Platform doesn't share stats"}>—</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {metricValue(stat?.shares, (stat?.hasShares ?? false) || !stat?.published) ?? (
                        <span className="text-muted-foreground" title={METRIC_GAP_REASON[account.platform] ?? "Platform doesn't share stats"}>—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2 pr-4 tabular-nums text-muted-foreground">{stat?.last ? stat.last.toISOString().slice(0, 10) : "No posts yet"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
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
          filtered ? (
            <EmptyState
              compact
              icon={History}
              title="No posts match these filters"
              description={params.status === "FAILED" ? "No failed posts. Everything that was attempted went out." : "Try another status or network, or clear the filters."}
              action={{ label: "Clear filters", href: "/dashboard/history", variant: "secondary" }}
            />
          ) : (
            <ScopedEmptyState
              icon={History}
              brandName={current?.workspace.name ?? "this brand"}
              all={all}
              otherCount={otherCount}
              title={all ? "Nothing has gone out yet" : `Nothing has gone out for ${current?.workspace.name ?? "this brand"} yet`}
              description="Posts appear here once they're published or attempted. Scheduled posts wait in the Queue and Calendar."
            />
          )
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
            const video = post.media.map((item) => item.mediaAsset).find((asset) => asset.status === "ready" && (asset.kind === "VIDEO" || asset.contentType.startsWith("video/")));
            const onYoutube = post.targets.find((t) => t.socialAccount.platform === "YOUTUBE" && t.platformUrl)?.platformUrl;
            const playUrl = video ? `/api/media/file/${video.id}` : onYoutube;
            const ok = post.targets.filter((t) => t.status === "PUBLISHED" || t.status === "REMINDED").length;
            return (
              <li key={post.id} className="rounded-xl bg-card p-4 border border-border shadow-card">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill status={post.status} scheduledAt={post.scheduledAt} />
                      <span className="text-xs text-muted-foreground">
                        {brands.get(post.workspaceId)?.name} · {when ? formatInZone(when, zone) : "No date yet"} · {ok}/{post.targets.length} networks
                      </span>
                      <PlatformBadges targets={post.targets.map((t) => ({ platform: t.socialAccount.platform, status: t.status, account: `@${t.socialAccount.username}` }))} />
                    </div>
                    <Link href={`/dashboard/posts/${post.id}`} className="mt-2 block truncate text-sm font-medium hover:underline">
                      {post.title || post.caption.slice(0, 110) || "Untitled"}
                    </Link>
                    {playUrl ? (
                      <div className="mt-2">
                        <VideoPreviewButton
                          title={post.title || post.caption.slice(0, 110) || "Untitled"}
                          url={playUrl}
                          vertical
                          badges={[brands.get(post.workspaceId)?.name ?? "Brand"]}
                          facts={[{ label: "Views", value: num(sum.views) }, { label: "Likes", value: num(sum.likes) }, { label: "Comments", value: num(sum.comments) }]}
                          when={when ? formatInZone(when, zone) : null}
                        />
                      </div>
                    ) : null}
                    <PostRating postId={post.id} initial={post.ownerRating} title={post.title || post.caption.slice(0, 60) || "Untitled"} />
                    {post.failureReason && post.status !== "PUBLISHED" ? <p role="alert" className="mt-2 rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-xs leading-5 break-words text-danger-ink">{post.failureReason}</p> : null}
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
                <div className="mt-3 rounded-xl border border-border bg-card shadow-card">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                    <thead className="bg-muted text-muted-foreground">
                      <tr>
                        {["Network", "Account", "Result", "Link", "Views", "Likes", "Comments", "Shares", "Stats updated"].map((head) => (
                          <th key={head} className="whitespace-nowrap px-3 py-2 font-medium">{head}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-divider">
                      {post.targets.map((target) => (
                        <tr key={target.id}>
                          <td className="whitespace-nowrap px-3 py-2"><PlatformBadge platform={target.socialAccount.platform} status={target.status} /></td>
                          <td className="whitespace-nowrap px-3 py-2">@{target.socialAccount.username}</td>
                          <td className="px-3 py-2">
                            <StatusPill status={target.status} />
                            {target.failureReason ? <p className="mt-1 max-w-xs rounded-md border border-danger-border bg-danger-soft px-2 py-1 whitespace-normal break-words text-danger-ink">{target.failureReason}</p> : null}
                          </td>
                          <td className="px-3 py-2">
                            {target.platformUrl ? (
                              <a href={target.platformUrl} target="_blank" rel="noreferrer" className="underline">Open post</a>
                            ) : (
                              <span className="text-muted-foreground">{target.status === "PUBLISHED" ? "No link shared" : "Not posted yet"}</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2">{metric(target.views, target.status, target.metricsSyncedAt)}</td>
                          <td className="whitespace-nowrap px-3 py-2">{metric(target.likes, target.status, target.metricsSyncedAt)}</td>
                          <td className="whitespace-nowrap px-3 py-2">{metric(target.comments, target.status, target.metricsSyncedAt)}</td>
                          <td className="whitespace-nowrap px-3 py-2">{metric(target.shares, target.status, target.metricsSyncedAt)}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{target.metricsSyncedAt ? formatInZone(target.metricsSyncedAt, zone) : "Not synced yet"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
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
    <Link href={href} className={`rounded-full border px-2.5 py-1 font-medium capitalize transition-colors ${active ? "border-brand-300 bg-brand-50 text-brand-700" : "border-border bg-card text-ink-secondary hover:border-border-strong hover:text-foreground"}`}>
      {children}
    </Link>
  );
}
