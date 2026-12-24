import { corsPreflight } from "@/lib/api-auth";
import { jsonError, jsonOk, requireApiAuth, workspaceScope } from "@/lib/api-auth";
import { prisma } from "@/lib/db";
import { presentBilling } from "@/lib/entitlements";
import { withApi } from "@/lib/api-error";

export const dynamic = "force-dynamic";

export const GET = withApi(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  const scope = workspaceScope(auth.principal, id);
  if (scope === "__denied__" || scope === "__none__") return jsonError("forbidden", 403);

  const brand = await prisma.workspace.findUnique({
    where: { id },
    include: {
      billingAccount: { include: { owner: { select: { email: true, name: true } } } },
      accounts: { where: { health: { not: "DISCONNECTED" } }, select: { id: true, platform: true, username: true, displayName: true, health: true } },
      members: { select: { role: true, user: { select: { email: true, name: true } } } },
    },
  });
  if (!brand) return jsonError("Brand not found.", 404);
  return jsonOk({
    brand: {
      id: brand.id,
      name: brand.name,
      slug: brand.slug,
      timezone: brand.timezone,
      plan: presentBilling(brand.billingAccount.plan).plan,
      status: presentBilling(brand.billingAccount.plan).status,
      trialEndsAt: null,
      owner: brand.billingAccount.owner.email,
      members: brand.members.map((m) => ({ email: m.user.email, name: m.user.name, role: m.role })),
      accounts: brand.accounts,
    },
  });
});

/**
 * Edit a brand. Brand tokens may change name, timezone and logo on their own brand;
 * superadmin tokens may also change slug, owner, plan, billingStatus and trialEndsAt.
 */
export const PATCH = withApi(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  const scope = workspaceScope(auth.principal, id);
  if (scope === "__denied__" || scope === "__none__") return jsonError("forbidden", 403);
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid json", 400);
  }
  const str = (k: string) => (typeof body[k] === "string" ? (body[k] as string) : undefined);
  if (auth.principal.source === "token" && auth.principal.userId) {
    // Personal tokens edit the brand exactly like the signed-in owner does in the app (name, description, timezone, logo),
    // and only if that user is an admin/owner of the brand.
    const { updateBrandForUser } = await import("@/lib/brand-update");
    const input: Record<string, unknown> = {};
    for (const k of ["name", "description", "timezone", "logoUrl"]) if (k in body) input[k] = body[k];
    if ("logo" in body && !("logoUrl" in body)) input.logoUrl = body.logo;
    const outcome = await updateBrandForUser(auth.principal.userId, id, input);
    if (!outcome.ok) return jsonError(outcome.error, outcome.status);
    return jsonOk({ brand: outcome.brand });
  }
  const adminOnly = ["slug", "ownerEmail", "plan", "billingStatus", "trialEndsAt"].filter((k) => k in body);
  if (adminOnly.length && !auth.principal.superadmin) return jsonError(`superadmin token required for: ${adminOnly.join(", ")}`, 403);
  const { adminUpdateBrand } = await import("@/lib/admin-brand-ops");
  const result = await adminUpdateBrand({
    brandId: id,
    name: str("name"),
    timezone: str("timezone"),
    logo: body.logo === null ? null : str("logo"),
    slug: str("slug"),
    ownerEmail: str("ownerEmail"),
    plan: str("plan"),
    billingStatus: str("billingStatus"),
    trialEndsAt: body.trialEndsAt === null ? null : str("trialEndsAt"),
    actorId: null,
  });
  if (!result.ok) return jsonError(result.error, result.status);
  return jsonOk({ brand: result.brand });
});

/** Permanently delete a brand. Superadmin only; confirmName must equal the brand name. */
export const DELETE = withApi(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const auth = await requireApiAuth(request, { superadmin: true });
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  const url = new URL(request.url);
  let confirmName = url.searchParams.get("confirmName") ?? "";
  if (!confirmName) {
    try {
      confirmName = String(((await request.json()) as { confirmName?: string }).confirmName ?? "");
    } catch {
      confirmName = "";
    }
  }
  const { adminDeleteBrand } = await import("@/lib/admin-brand-ops");
  const result = await adminDeleteBrand({ brandId: id, confirmName, actorId: null });
  if (!result.ok) return jsonError(result.error, result.status);
  return jsonOk({ deleted: true, id });
});

export const OPTIONS = corsPreflight;
