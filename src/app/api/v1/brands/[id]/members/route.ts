import { corsPreflight } from "@/lib/api-auth";
import { jsonError, jsonOk, requireApiAuth } from "@/lib/api-auth";
import { adminSetMember } from "@/lib/admin-brand-ops";
import { withApi } from "@/lib/api-error";

export const dynamic = "force-dynamic";

/** Add a user (by email or userId) to a brand with a role. Superadmin only. */
export const POST = withApi(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const auth = await requireApiAuth(request, { superadmin: true });
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid json", 400);
  }
  const result = await adminSetMember({
    brandId: id,
    email: typeof body.email === "string" ? body.email : undefined,
    userId: typeof body.userId === "string" ? body.userId : undefined,
    role: String(body.role ?? "EDITOR"),
    actorId: null,
  });
  if (!result.ok) return jsonError(result.error, result.status);
  return jsonOk({ brand: result.brand });
});

export const OPTIONS = corsPreflight;
