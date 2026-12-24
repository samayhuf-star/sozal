import { corsPreflight, jsonError, jsonOk, requireApiAuth, workspaceFilter } from "@/lib/api-auth";
import { withApi } from "@/lib/api-error";
import { prisma } from "@/lib/db";
import { FAILED_WINDOW_DAYS } from "@/lib/failed-posts";

export const dynamic = "force-dynamic";

/** Failed and partially published posts from the last 7 days (or ?days=1..90). ?dismissed=1 includes dismissed failures. */
export const GET = withApi(async (request: Request) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const url = new URL(request.url);
  const filter = workspaceFilter(auth.principal, url.searchParams.get("brandId") ?? url.searchParams.get("workspaceId"));
  if ("error" in filter) return jsonError("forbidden", 403);
  const days = Math.min(90, Math.max(1, Number(url.searchParams.get("days") ?? FAILED_WINDOW_DAYS) || FAILED_WINDOW_DAYS));
  const since = new Date(Date.now() - days * 86_400_000);
  const posts = await prisma.post.findMany({
    where: {
      ...(filter.ids === null ? {} : { workspaceId: { in: filter.ids } }),
      status: { in: ["FAILED", "PARTIAL"] },
      updatedAt: { gte: since },
      ...(url.searchParams.get("dismissed") === "1" ? {} : { failureDismissedAt: null }),
    },
    orderBy: { updatedAt: "desc" },
    take: 200,
    select: {
      id: true,
      workspaceId: true,
      title: true,
      caption: true,
      status: true,
      scheduledAt: true,
      updatedAt: true,
      failureReason: true,
      failureDismissedAt: true,
      workspace: { select: { name: true } },
      targets: { select: { socialAccountId: true, status: true, failureReason: true, socialAccount: { select: { platform: true, username: true, health: true } } } },
    },
  });
  return jsonOk({
    days,
    posts: posts.map((post) => ({
      id: post.id,
      brandId: post.workspaceId,
      brand: post.workspace.name,
      title: post.title,
      caption: post.caption,
      status: post.status,
      scheduledAt: post.scheduledAt,
      updatedAt: post.updatedAt,
      failureReason: post.failureReason,
      dismissed: Boolean(post.failureDismissedAt),
      targets: post.targets.map((t) => ({ accountId: t.socialAccountId, platform: t.socialAccount.platform, username: t.socialAccount.username, health: t.socialAccount.health, status: t.status, error: t.failureReason })),
    })),
  });
});

export const OPTIONS = corsPreflight;
