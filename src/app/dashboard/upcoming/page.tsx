import Link from "next/link";

import { PostMediaPreview } from "@/components/post-media-preview";
import { StatusPill } from "@/components/status-pill";
import { requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { formatInZone } from "@/lib/time";

export const dynamic = "force-dynamic";

const DAYS = 30;

export default async function UpcomingPage() {
  const user = await requireUser();
  const { scope, all } = await resolveWorkspace(user.id);
  const brands = new Map(scope.map((member) => [member.workspaceId, member.workspace]));

  const now = new Date();
  const end = new Date(now.getTime() + DAYS * 24 * 60 * 60 * 1000);

  const posts = await prisma.post.findMany({
    where: {
      workspaceId: { in: Array.from(brands.keys()) },
      scheduledAt: { gte: now, lt: end },
      status: { in: ["SCHEDULED", "PUBLISHING", "DRAFT", "FAILED", "PARTIAL"] },
    },
    include: {
      targets: { include: { socialAccount: true } },
      media: { include: { mediaAsset: true }, orderBy: { sortOrder: "asc" } },
    },
    orderBy: { scheduledAt: "asc" },
  });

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
            {posts.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-8 text-muted-foreground">Nothing scheduled in the next {DAYS} days for any brand.</td>
              </tr>
            ) : null}
            {posts.map((post) => {
              const brand = brands.get(post.workspaceId);
              const zone = brand?.timezone ?? "Asia/Kolkata";
              return (
                <tr key={post.id} className="hover:bg-muted/50">
                  <td className="whitespace-nowrap px-4 py-2">{post.scheduledAt ? formatInZone(post.scheduledAt, zone, { weekday: "short" }) : "—"}</td>
                  <td className="whitespace-nowrap px-4 py-2">{brand?.name}</td>
                  <td className="px-4 py-2 text-muted-foreground">{post.targets.map((t) => `${t.socialAccount.platform} @${t.socialAccount.username}`).join(", ") || "—"}</td>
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
                  <td className="px-4 py-2"><StatusPill status={post.status} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
