import { jsonError, jsonOk, requireApiAuth, workspaceScope } from "@/lib/api-auth";
import { withApi } from "@/lib/api-error";
import { bulkRequestSchema } from "@/lib/bulk-posts";
import { runBulk } from "@/lib/bulk-posts-exec";

export const dynamic = "force-dynamic";

const requestSchema = bulkRequestSchema.extend({ brandId: bulkRequestSchema.shape.postIds.element.optional() });

/**
 * POST /api/v1/posts/bulk: change many posts at once (reschedule, move to draft, edit, schedule drafts).
 * Auth: Bearer API key (workspace key for its own brand, superadmin key for any brand).
 * Send `dryRun: true` to get the planned changes without writing anything.
 */
export const POST = withApi(async (request: Request) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const { principal } = auth;

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return jsonError("invalid json", 400);
  }
  const parsed = requestSchema.safeParse(json);
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: "validation", issues: parsed.error.issues.slice(0, 10).map((issue) => ({ path: issue.path.join("."), message: issue.message })) },
      { status: 400 },
    );
  }
  const { brandId, ...body } = parsed.data;

  const scope = workspaceScope(principal, brandId ?? null);
  if (scope === "__denied__" || scope === "__none__") return jsonError("forbidden", 403);
  // null = superadmin without a brand filter: every brand.
  const workspaceIds = scope === null ? null : [scope];

  const result = await runBulk(body, {
    userId: null,
    source: "api",
    label: principal.name,
    workspaceIds,
  });
  return jsonOk({ ...result });
});
