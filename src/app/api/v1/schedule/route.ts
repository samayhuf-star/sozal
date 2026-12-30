import { corsPreflight } from "@/lib/api-auth";
import { jsonError, jsonOk, requireApiAuth, workspaceFilter, workspaceScope, workspaceWhere } from "@/lib/api-auth";
import { requestedAccounts, writePost } from "@/lib/api-posts";
import { prisma } from "@/lib/db";
import { withApi } from "@/lib/api-error";

export const dynamic = "force-dynamic";

export const GET = withApi(async (request: Request) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const url = new URL(request.url);
  const filter = workspaceFilter(auth.principal, url.searchParams.get("brandId") ?? url.searchParams.get("workspaceId"));
  if ("error" in filter) return jsonError("forbidden", 403);

  const posts = await prisma.post.findMany({
    where: {
      status: { in: ["SCHEDULED", "PUBLISHING"] },
      ...workspaceWhere(filter),
    },
    orderBy: { scheduledAt: "asc" },
    take: 200,
    select: {
      id: true,
      workspaceId: true,
      title: true,
      caption: true,
      status: true,
      timezone: true,
      scheduledAt: true,
      workspace: { select: { name: true, slug: true } },
      targets: { select: { socialAccount: { select: { platform: true, username: true } } } },
    },
  });
  return jsonOk({
    posts: posts.map((post) => ({
      id: post.id,
      brandId: post.workspaceId,
      brand: post.workspace.name,
      title: post.title,
      caption: post.caption,
      status: post.status,
      timezone: post.timezone,
      scheduledAt: post.scheduledAt,
      targets: post.targets.map((t) => ({ platform: t.socialAccount.platform, username: t.socialAccount.username })),
    })),
  });
});

export const POST = withApi(async (request: Request) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid json", 400);
  }
  const brandId = String(body.brandId ?? body.workspaceId ?? "");
  if (!brandId) return jsonError("brandId is required", 400);
  const scope = workspaceScope(auth.principal, brandId);
  if (scope === "__denied__" || scope === "__none__") return jsonError("forbidden", 403);
  if (auth.principal.source === "token" && body.intent === "now") {
    return jsonError("Personal API tokens can create draft or scheduled posts only. Publishing now stays in the Sozal app.", 400);
  }
  const targets = requestedAccounts(body.accountIds);
  if ("error" in targets) return jsonError(targets.error, 400);
  const result = await writePost({
    workspaceId: brandId,
    title: typeof body.title === "string" ? body.title : undefined,
    caption: String(body.caption ?? ""),
    timezone: typeof body.timezone === "string" ? body.timezone : undefined,
    scheduledLocal: typeof body.scheduledLocal === "string" ? body.scheduledLocal : undefined,
    scheduledAt: typeof body.scheduledAt === "string" ? body.scheduledAt : undefined,
    intent: body.intent === "now" ? "now" : "schedule",
    ...targets,
    autoApprove: true,
    mediaIds: Array.isArray(body.mediaIds) ? body.mediaIds.map(String) : [],
  });
  if (!result.ok) return jsonError(result.error, result.status);
  return jsonOk({ post: result.post }, 201);
});

export const OPTIONS = corsPreflight;
