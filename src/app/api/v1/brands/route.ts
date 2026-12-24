import { corsPreflight } from "@/lib/api-auth";
import { jsonError, jsonOk, requireApiAuth, workspaceFilter } from "@/lib/api-auth";
import { adminCreateBrand } from "@/lib/admin-brand-ops";
import { prisma } from "@/lib/db";
import { presentBilling } from "@/lib/entitlements";
import { withApi } from "@/lib/api-error";

export const dynamic = "force-dynamic";

export const GET = withApi(async (request: Request) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const url = new URL(request.url);
  const filter = workspaceFilter(auth.principal, url.searchParams.get("brandId") ?? url.searchParams.get("workspaceId"));
  if ("error" in filter) return jsonDenied();

  const brands = await prisma.workspace.findMany({
    where: filter.ids === null ? undefined : { id: { in: filter.ids } },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      slug: true,
      timezone: true,
      logoUrl: true,
      createdAt: true,
      billingAccount: { select: { plan: true, status: true, owner: { select: { email: true, name: true } } } },
      _count: { select: { accounts: true, posts: true, members: true } },
    },
  });

  return jsonOk({
    brands: brands.map((brand) => ({
      id: brand.id,
      name: brand.name,
      slug: brand.slug,
      timezone: brand.timezone,
      hasLogo: Boolean(brand.logoUrl),
      plan: presentBilling(brand.billingAccount.plan).plan,
      status: presentBilling(brand.billingAccount.plan).status,
      trialEndsAt: null,
      owner: brand.billingAccount.owner.email,
      accounts: brand._count.accounts,
      posts: brand._count.posts,
      members: brand._count.members,
      createdAt: brand.createdAt,
    })),
  });
});

function jsonDenied() {
  return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
}

/** Create a brand. Superadmin token only (brand tokens are tied to one existing brand). */
export const POST = withApi(async (request: Request) => {
  const auth = await requireApiAuth(request, { superadmin: true });
  if ("error" in auth) return auth.error;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid json", 400);
  }
  const result = await adminCreateBrand({
    name: String(body.name ?? ""),
    ownerEmail: String(body.ownerEmail ?? ""),
    timezone: typeof body.timezone === "string" ? body.timezone : undefined,
    logo: typeof body.logo === "string" ? body.logo : undefined,
    actorId: null,
  });
  if (!result.ok) return jsonError(result.error, result.status);
  return jsonOk({ brand: result.brand }, 201);
});

export const OPTIONS = corsPreflight;
