import { corsPreflight } from "@/lib/api-auth";
import { jsonError, jsonOk, requireApiAuth, workspaceScope } from "@/lib/api-auth";
import { prisma } from "@/lib/db";
import { withApi } from "@/lib/api-error";

export const dynamic = "force-dynamic";

export const GET = withApi(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  const post = await prisma.post.findUnique({
    where: { id },
    include: {
      workspace: { select: { id: true, name: true, slug: true } },
      targets: { include: { socialAccount: { select: { platform: true, username: true } } } },
      media: { include: { mediaAsset: { select: { id: true, kind: true, filename: true, publicUrl: true } } } },
    },
  });
  if (!post) return jsonError("Post not found.", 404);
  const scope = workspaceScope(auth.principal, post.workspaceId);
  if (scope === "__denied__" || scope === "__none__") return jsonError("forbidden", 403);
  return jsonOk({
    post: {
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
      media: post.media.map((m) => m.mediaAsset),
    },
  });
});

/** Edit a post's title, caption or media (mediaIds replaces its video/pictures); not published ones. Use POST /posts/{id}/schedule to change timing. */
export const PATCH = withApi(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  const post = await prisma.post.findUnique({ where: { id }, select: { workspaceId: true } });
  if (!post) return jsonError("Post not found.", 404);
  const scope = workspaceScope(auth.principal, post.workspaceId);
  if (scope === "__denied__" || scope === "__none__") return jsonError("forbidden", 403);
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid json", 400);
  }
  const { adminUpdatePost } = await import("@/lib/admin-brand-ops");
  const result = await adminUpdatePost({
    postId: id,
    title: body.title === null ? null : typeof body.title === "string" ? body.title : undefined,
    caption: typeof body.caption === "string" ? body.caption : undefined,
    mediaIds: Array.isArray(body.mediaIds) && body.mediaIds.every((id) => typeof id === "string") ? (body.mediaIds as string[]) : undefined,
    actorId: null,
  });
  if (!result.ok) return jsonError(result.error, result.status);
  return jsonOk({ updated: true, id });
});

/** Delete a draft, failed, or not-yet-sent scheduled post. Requires ?confirm=DELETE. */
export const DELETE = withApi(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  const post = await prisma.post.findUnique({ where: { id }, select: { workspaceId: true } });
  if (!post) return jsonError("Post not found.", 404);
  const scope = workspaceScope(auth.principal, post.workspaceId);
  if (scope === "__denied__" || scope === "__none__") return jsonError("forbidden", 403);
  const { adminDeletePost } = await import("@/lib/admin-brand-ops");
  const result = await adminDeletePost({ postId: id, confirm: new URL(request.url).searchParams.get("confirm") ?? "", actorId: null });
  if (!result.ok) return jsonError(result.error, result.status);
  return jsonOk({ deleted: true, id });
});

export const OPTIONS = corsPreflight;
