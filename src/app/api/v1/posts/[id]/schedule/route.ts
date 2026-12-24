import { corsPreflight } from "@/lib/api-auth";
import { jsonError, jsonOk, requireApiAuth, workspaceScope } from "@/lib/api-auth";
import { writePost } from "@/lib/api-posts";
import { prisma } from "@/lib/db";
import { withApi } from "@/lib/api-error";

export const dynamic = "force-dynamic";

export const POST = withApi(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  const existing = await prisma.post.findUnique({
    where: { id },
    include: { targets: true, media: true },
  });
  if (!existing) return jsonError("Post not found.", 404);
  const scope = workspaceScope(auth.principal, existing.workspaceId);
  if (scope === "__denied__" || scope === "__none__") return jsonError("forbidden", 403);

  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const intent = body.intent === "now" ? "now" : "schedule";
  const result = await writePost({
    workspaceId: existing.workspaceId,
    postId: existing.id,
    title: existing.title ?? undefined,
    caption: existing.caption,
    timezone: typeof body.timezone === "string" ? body.timezone : existing.timezone,
    scheduledLocal: typeof body.scheduledLocal === "string" ? body.scheduledLocal : undefined,
    scheduledAt: typeof body.scheduledAt === "string" ? body.scheduledAt : undefined,
    intent,
    autoTargets: true,
    accountIds: existing.targets.map((t) => t.socialAccountId),
    overrides: existing.targets
      .filter((t) => t.captionOverride)
      .map((t) => ({ accountId: t.socialAccountId, caption: t.captionOverride as string })),
    mediaIds: existing.media.map((m) => m.mediaAssetId),
  });
  if (!result.ok) return jsonError(result.error, result.status);
  return jsonOk({ post: result.post });
});

export const OPTIONS = corsPreflight;
