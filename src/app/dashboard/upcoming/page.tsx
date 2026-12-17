import Link from "next/link";
import { CalendarClock } from "lucide-react";

import { PlatformBadges } from "@/components/platform-badge";
import { InlineError } from "@/components/inline-error";
import { PostMediaPreview } from "@/components/post-media-preview";
import { ScopedEmptyState, upcomingOnOtherBrands } from "@/components/queue-empty";
import { StatusPill } from "@/components/status-pill";
import { requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { load } from "@/lib/load";
import { UPCOMING_STATUSES } from "@/lib/post-dates";
import { formatInZone } from "@/lib/time";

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
        <h1 className="text-[28px] font-normal tracking-[-0.02em]">Next {DAYS} days</h1>
        <InlineError title="Couldn't load upcoming posts" message={loaded.message} hint={loaded.hint ?? "Try again in a moment."} reference={loaded.reference} retryHref="/dashboard/upcoming" />
      </div>
    );
  }
  const posts = loaded.data;
  const otherCount = posts.length === 0 && !all ? await upcomingOnOtherBrands(memberships.map((member) => member.workspaceId), Array.from(brands.keys())) : 0;

  const perBrand = new Map<string, number>();
  for (const post of posts) perBrand.set(post.workspaceId, (perBrand.get(post.workspaceId) ?? 0) + 1);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] font-normal tracking-[-0.02em]">Next {DAYS} days{all ? " · all brands" : ` · ${scope[0]?.workspace.name ?? ""}`}</h1>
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

      <div className="overflow-x-auto rounded-2xl ring-1 ring-foreground/10">
        <table className="w-full text-left text-sm">
          <thead className="bg-secondary/50 text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">Brand</th>
              <th className="px-4 py-3 font-medium">Posts</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {Array.from(brands.values()).map((brand) => (
              <tr key={brand.id}>
                <td className="px-4 py-2 font-medium">{brand.name}</td>
                <td className="px-4 py-2">{perBrand.get(brand.id) ?? 0}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {posts.length === 0 ? null : (
      <div className="overflow-x-auto rounded-2xl ring-1 ring-foreground/10">
        <table className="w-full text-left text-sm">
          <thead className="bg-secondary/50 text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">When</th>
              <th className="px-4 py-3 font-medium">Brand</th>
              <th className="px-4 py-3 font-medium">Accounts</th>
              <th className="px-4 py-3 font-medium">Media</th>
              <th className="px-4 py-3 font-medium">Post</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {posts.map((post) => {
              const brand = brands.get(post.workspaceId);
              const zone = brand?.timezone ?? "Asia/Kolkata";
              return (
                <tr key={post.id} className="hover:bg-muted/50">
                  <td className="whitespace-nowrap px-4 py-2">{post.scheduledAt ? formatInZone(post.scheduledAt, zone, { weekday: "short" }) : "No date"}</td>
                  <td className="whitespace-nowrap px-4 py-2">{brand?.name}</td>
                  <td className="px-4 py-2 text-muted-foreground">
                    <PlatformBadges
                      targets={post.targets.map((t) => ({ platform: t.socialAccount.platform, status: t.status, account: `@${t.socialAccount.username}` }))}
                      empty="No accounts picked"
                    />
                  </td>
                  <td className="px-4 py-2">
                    <PostMediaPreview
                      compact
                      media={post.media.map((item) => ({
                        id: item.mediaAsset.id,
                        url: item.mediaAsset.publicUrl ?? `/api/media/file/${item.mediaAssetId}`,
                        kind: item.mediaAsset.kind,
                        contentType: item.mediaAsset.contentType,
                      }))}
                    />
                  </td>
                  <td className="max-w-md truncate px-4 py-2">
                    <Link className="font-medium hover:underline" href={`/dashboard/posts/${post.id}`}>{post.caption.slice(0, 80) || "Untitled"}</Link>
                  </td>
                  <td className="px-4 py-2"><StatusPill status={post.status} scheduledAt={post.scheduledAt} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      )}
    </div>
  );
}
