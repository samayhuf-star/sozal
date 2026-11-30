import { jsonError, jsonOk, requireApiAuth, workspaceScope } from "@/lib/api-auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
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
}
