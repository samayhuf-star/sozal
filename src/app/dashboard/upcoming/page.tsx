import Link from "next/link";
import { CalendarClock } from "lucide-react";

import { PlatformBadges } from "@/components/platform-badge";
import { InlineError } from "@/components/inline-error";
import { PostChangeButton } from "@/components/post-change-button";
import { SelectablePostTable } from "@/components/selectable-posts";
import { PostMediaPreview } from "@/components/post-media-preview";
import { ScopedEmptyState, upcomingOnOtherBrands } from "@/components/queue-empty";
import { StatusPill } from "@/components/status-pill";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { bulkAccountsFor } from "@/lib/bulk-accounts";
import { load } from "@/lib/load";
import { UPCOMING_STATUSES } from "@/lib/post-dates";
import { formatInZone } from "@/lib/time";

export const metadata = { title: "Next 30 days" };

export const dynamic = "force-dynamic";

const DAYS = 30;

export default async function UpcomingPage() {
  const user = await requireUser();
  const { scope, all, memberships, current } = await resolveWorkspace(user.id);
  const brands = new Map(scope.map((member) => [member.workspaceId, member.workspace]));

  const now = new Date();
  const end = new Date(now.getTime() + DAYS * 24 * 60 * 60 * 1000);

  const loaded = await load("upcoming posts", () => prisma.post.findMany({
    where: {
      workspaceId: { in: Array.from(brands.keys()) },
      scheduledAt: { gte: now, lt: end },
      // Only items still waiting to go out. Posts that already went out (even early, with a future scheduledAt) are excluded.
      status: { in: [...UPCOMING_STATUSES] },
      publishedAt: null,
      dismissedAt: null,
    },
    include: {
      targets: { include: { socialAccount: true } },
      media: { include: { mediaAsset: true }, orderBy: { sortOrder: "asc" } },
    },
    orderBy: { scheduledAt: "asc" },
  }));
  if (!loaded.ok) {
    return (
      <div className="space-y-6">
        <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Next {DAYS} days</h1>
        <InlineError title="Couldn't load upcoming posts" message={loaded.message} hint={loaded.hint ?? "Try again in a moment."} reference={loaded.reference} retryHref="/dashboard/upcoming" />
      </div>
    );
  }
  const posts = loaded.data;
  const otherCount = posts.length === 0 && !all ? await upcomingOnOtherBrands(memberships.map((member) => member.workspaceId), Array.from(brands.keys())) : 0;

  const editableBrands = new Set(memberships.filter((member) => hasRole(member.role, "EDITOR")).map((member) => member.workspaceId));
  const bulkAccounts = await bulkAccountsFor(Array.from(editableBrands));

  const perBrand = new Map<string, number>();
  for (const post of posts) perBrand.set(post.workspaceId, (perBrand.get(post.workspaceId) ?? 0) + 1);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Next {DAYS} days{all ? " · all brands" : ` · ${scope[0]?.workspace.name ?? ""}`}</h1>
        <p className="text-sm text-muted-foreground">
          {posts.length} post{posts.length === 1 ? "" : "s"} across {brands.size} brand{brands.size === 1 ? "" : "s"}.{" "}
          <Link className="underline" href="/dashboard/calendar">Back to calendar</Link>
        </p>
      </div>

      {posts.length === 0 ? (
        <ScopedEmptyState
          icon={CalendarClock}
          brandName={current?.workspace.name ?? "this brand"}
          all={all}
          otherCount={otherCount}
          title={all ? `Nothing scheduled in the next ${DAYS} days` : `Nothing scheduled for ${current?.workspace.name ?? "this brand"} in the next ${DAYS} days`}
          description="Schedule a post or approve drafts in the Queue to fill the next month."
        />
      ) : null}

      <div className="rounded-xl border border-border bg-card shadow-card">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
          <thead className="bg-muted text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">Brand</th>
              <th className="px-4 py-3 font-medium">Posts</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-divider">
            {Array.from(brands.values()).map((brand) => (
              <tr key={brand.id}>
                <td className="px-4 py-2 font-medium">{brand.name}</td>
                <td className="px-4 py-2 tabular-nums">{perBrand.get(brand.id) ?? 0}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      {posts.length === 0 ? null : (
        <SelectablePostTable
          headers={["When", "Brand", "Accounts", "Media", "Post", "Status"]}
          accounts={bulkAccounts}
          rows={posts.map((post) => {
            const brand = brands.get(post.workspaceId);
            const zone = brand?.timezone ?? "Asia/Kolkata";
            const title = post.caption.slice(0, 80) || "Untitled";
            return {
              id: post.id,
              workspaceId: post.workspaceId,
              title,
              canSelect: editableBrands.has(post.workspaceId),
              cells: [
                <span key="when" className="whitespace-nowrap tabular-nums">{post.scheduledAt ? formatInZone(post.scheduledAt, zone, { weekday: "short" }) : "No date"}</span>,
                <span key="brand" className="whitespace-nowrap">{brand?.name}</span>,
                <PlatformBadges
                  key="accounts"
                  targets={post.targets.map((t) => ({ platform: t.socialAccount.platform, status: t.status, account: `@${t.socialAccount.username}` }))}
                  empty="No accounts picked"
                />,
                <PostMediaPreview
                  key="media"
                  compact
                  title={post.title || title}
                  media={post.media.map((item) => ({
                    id: item.mediaAsset.id,
                    url: item.mediaAsset.publicUrl ?? `/api/media/file/${item.mediaAssetId}`,
                    kind: item.mediaAsset.kind,
                    contentType: item.mediaAsset.contentType,
                  }))}
                />,
                <Link key="post" className="block max-w-md truncate font-medium hover:underline" href={`/dashboard/posts/${post.id}`}>{title}</Link>,
                <span key="status" className="inline-flex items-center gap-2">
                  <StatusPill status={post.status} scheduledAt={post.scheduledAt} />
                  {post.status === "SCHEDULED" && editableBrands.has(post.workspaceId) ? <PostChangeButton postId={post.id} title={title} className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-card px-2 text-xs font-medium text-ink-secondary transition-colors hover:border-border-strong hover:text-foreground" /> : null}
                </span>,
              ],
            };
          })}
        />
      )}
    </div>
  );
}
