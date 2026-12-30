import { corsPreflight } from "@/lib/api-auth";
import { jsonError, jsonOk, requireApiAuth, workspaceFilter, workspaceScope, workspaceWhere } from "@/lib/api-auth";
import { requestedAccounts, writePost, type PostIntent } from "@/lib/api-posts";
import { prisma } from "@/lib/db";
import { withApi } from "@/lib/api-error";

export const dynamic = "force-dynamic";

const STATUSES = ["DRAFT", "SCHEDULED", "PUBLISHING", "PUBLISHED", "FAILED", "PARTIAL"] as const;

export const GET = withApi(async (request: Request) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const url = new URL(request.url);
  const filter = workspaceFilter(auth.principal, url.searchParams.get("brandId") ?? url.searchParams.get("workspaceId"));
  if ("error" in filter) return jsonError("forbidden", 403);
  const status = url.searchParams.get("status")?.toUpperCase();
  const take = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") ?? 50) || 50));
  const skip = Math.max(0, Number(url.searchParams.get("offset") ?? 0) || 0);

  const posts = await prisma.post.findMany({
    where: {
      ...workspaceWhere(filter),
      ...(status && (STATUSES as readonly string[]).includes(status) ? { status: status as (typeof STATUSES)[number] } : {}),
    },
    orderBy: [{ scheduledAt: "asc" }, { createdAt: "desc" }],
    take,
    skip,
    select: {
      id: true,
      workspaceId: true,
      title: true,
      caption: true,
      status: true,
      timezone: true,
      scheduledAt: true,
      publishedAt: true,
      createdAt: true,
      failureReason: true,
      workspace: { select: { name: true, slug: true } },
      targets: { select: { socialAccountId: true, status: true, platformUrl: true, socialAccount: { select: { platform: true, username: true } } } },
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
      publishedAt: post.publishedAt,
      createdAt: post.createdAt,
      failureReason: post.failureReason,
      targets: post.targets.map((t) => ({
        accountId: t.socialAccountId,
        platform: t.socialAccount.platform,
        username: t.socialAccount.username,
        status: t.status,
        url: t.platformUrl,
      })),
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
  const scope = workspaceScope(auth.principal, brandId || null);
  if (!brandId) return jsonError("brandId is required", 400);
  if (scope === "__denied__" || scope === "__none__") return jsonError("forbidden", 403);

  const intent = (String(body.intent ?? "draft") as PostIntent);
  if (!["draft", "schedule", "now"].includes(intent)) return jsonError("intent must be draft, schedule, or now", 400);
  if (auth.principal.source === "token" && intent === "now") {
    return jsonError("Personal API tokens can create draft or scheduled posts only. Publishing now stays in the Sozal app.", 400);
  }

  const targets = requestedAccounts(body.accountIds);
  if ("error" in targets) return jsonError(targets.error, 400);
  const result = await writePost({
    workspaceId: brandId,
    authorId: auth.principal.source === "token" ? auth.principal.userId ?? null : undefined,
    postId: typeof body.postId === "string" ? body.postId : undefined,
    title: typeof body.title === "string" ? body.title : undefined,
    caption: String(body.caption ?? ""),
    timezone: typeof body.timezone === "string" ? body.timezone : undefined,
    scheduledLocal: typeof body.scheduledLocal === "string" ? body.scheduledLocal : undefined,
    scheduledAt: typeof body.scheduledAt === "string" ? body.scheduledAt : undefined,
    intent,
    ...targets,
    // Editing a post without naming accounts keeps the ones it has.
    keepTargets: targets.autoTargets,
    autoApprove: true,
    overrides: Array.isArray(body.overrides)
      ? body.overrides.map((row) => {
          const item = row as { accountId?: string; caption?: string };
          return { accountId: String(item.accountId ?? ""), caption: String(item.caption ?? "") };
        })
      : [],
    mediaIds: Array.isArray(body.mediaIds) ? body.mediaIds.map(String) : [],
  });
  if (!result.ok) return jsonError(result.error, result.status);
  return jsonOk({ post: result.post, warnings: result.warnings }, result.post && !body.postId ? 201 : 200);
});

export const OPTIONS = corsPreflight;
