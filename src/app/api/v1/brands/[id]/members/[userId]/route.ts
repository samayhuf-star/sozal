import { corsPreflight } from "@/lib/api-auth";
import { jsonError, jsonOk, requireApiAuth } from "@/lib/api-auth";
import { adminRemoveMember, adminSetMember } from "@/lib/admin-brand-ops";
import { withApi } from "@/lib/api-error";

export const dynamic = "force-dynamic";

/** Change a member's role on a brand. Superadmin only. */
export const PATCH = withApi(async (request: Request, ctx: { params: Promise<{ id: string; userId: string }> }) => {
  const auth = await requireApiAuth(request, { superadmin: true });
  if ("error" in auth) return auth.error;
  const { id, userId } = await ctx.params;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid json", 400);
  }
  const result = await adminSetMember({ brandId: id, userId, role: String(body.role ?? ""), actorId: null });
  if (!result.ok) return jsonError(result.error, result.status);
  return jsonOk({ brand: result.brand });
});

/** Remove a member from a brand (not the last owner). Superadmin only. */
export const DELETE = withApi(async (request: Request, ctx: { params: Promise<{ id: string; userId: string }> }) => {
  const auth = await requireApiAuth(request, { superadmin: true });
  if ("error" in auth) return auth.error;
  const { id, userId } = await ctx.params;
  const result = await adminRemoveMember({ brandId: id, userId, actorId: null });
  if (!result.ok) return jsonError(result.error, result.status);
  return jsonOk({ removed: true });
});

export const OPTIONS = corsPreflight;
