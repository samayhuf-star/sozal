import { corsPreflight, jsonError, jsonOk, requireApiAuth, workspaceScope } from "@/lib/api-auth";
import { withApi } from "@/lib/api-error";
import { principalHasBrandRole } from "@/lib/api-permissions";
import { prisma } from "@/lib/db";
import { retryFailedPostById } from "@/lib/post-retry";

export const dynamic = "force-dynamic";

/** Retry a failed or partially published post now (write scope). Only unsent targets are resent. */
export const POST = withApi(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  const post = await prisma.post.findUnique({ where: { id }, select: { workspaceId: true } });
  if (!post) return jsonError("Post not found.", 404);
  const scope = workspaceScope(auth.principal, post.workspaceId);
  if (scope === "__denied__" || scope === "__none__") return jsonError("Post not found.", 404);
  if (!(await principalHasBrandRole(auth.principal, post.workspaceId, "EDITOR"))) return jsonError("Editor access to this brand is required.", 403);
  const result = await retryFailedPostById(id);
  if (!result.ok) return jsonError(result.error, result.status);
  return jsonOk({ retried: true, id, status: result.status });
});

export const OPTIONS = corsPreflight;
