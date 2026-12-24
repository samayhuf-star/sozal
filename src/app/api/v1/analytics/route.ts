import { corsPreflight, jsonError, jsonOk, requireApiAuth, workspaceFilter, workspaceWhere } from "@/lib/api-auth";
import { withApi } from "@/lib/api-error";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Analytics summary for the brands this token can reach: post counts by status, per-account followers and post engagement. */
export const GET = withApi(async (request: Request) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const url = new URL(request.url);
  const filter = workspaceFilter(auth.principal, url.searchParams.get("brandId") ?? url.searchParams.get("workspaceId"));
  if ("error" in filter) return jsonError("forbidden", 403);
  const days = Math.min(365, Math.max(1, Number(url.searchParams.get("days") ?? 30) || 30));
  const since = new Date(Date.now() - days * 86_400_000);
  const where = workspaceWhere(filter);

  const [brands, byStatus, recentPublished, accounts] = await Promise.all([
    prisma.workspace.findMany({
      where: filter.ids === null ? undefined : { id: { in: filter.ids } },
      select: { id: true, name: true, slug: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.post.groupBy({ by: ["workspaceId", "status"], where, _count: { _all: true } }),
    prisma.post.count({ where: { ...where, status: "PUBLISHED", publishedAt: { gte: since } } }),
    prisma.socialAccount.findMany({
      where: { ...where, disconnectedAt: null },
      orderBy: [{ platform: "asc" }, { username: "asc" }],
      select: { id: true, workspaceId: true, platform: true, username: true, displayName: true, health: true },
    }),
  ]);

  const accountIds = accounts.map((a) => a.id);
  const [followers, engagement] = await Promise.all([
    prisma.accountMetricSnapshot.findMany({
      where: { socialAccountId: { in: accountIds } },
      orderBy: { day: "desc" },
      distinct: ["socialAccountId"],
    }),
    prisma.postTarget.groupBy({
      by: ["socialAccountId"],
      where: { socialAccountId: { in: accountIds }, status: "PUBLISHED" },
      _sum: { likes: true, comments: true, views: true, shares: true },
      _count: { _all: true },
    }),
  ]);
  const followerBy = new Map(followers.map((f) => [f.socialAccountId, f]));
  const engagementBy = new Map(engagement.map((e) => [e.socialAccountId, e]));

  return jsonOk({
    days,
    since: since.toISOString(),
    brands: brands.map((brand) => ({
      id: brand.id,
      name: brand.name,
      slug: brand.slug,
      posts: Object.fromEntries(byStatus.filter((row) => row.workspaceId === brand.id).map((row) => [row.status, row._count._all])),
    })),
    totals: {
      postsByStatus: byStatus.reduce<Record<string, number>>((acc, row) => {
        acc[row.status] = (acc[row.status] ?? 0) + row._count._all;
        return acc;
      }, {}),
      publishedInPeriod: recentPublished,
      accounts: accounts.length,
    },
    accounts: accounts.map((account) => {
      const f = followerBy.get(account.id);
      const e = engagementBy.get(account.id);
      return {
        id: account.id,
        brandId: account.workspaceId,
        platform: account.platform,
        username: account.username,
        displayName: account.displayName,
        health: account.health,
        followers: f?.followers ?? null,
        followersCapturedAt: f?.day ?? null,
        publishedPosts: e?._count._all ?? 0,
        likes: e?._sum.likes ?? null,
        comments: e?._sum.comments ?? null,
        views: e?._sum.views ?? null,
        shares: e?._sum.shares ?? null,
      };
    }),
  });
});

export const OPTIONS = corsPreflight;
