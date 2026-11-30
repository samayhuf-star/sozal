import { jsonOk, requireApiAuth, workspaceScope } from "@/lib/api-auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const url = new URL(request.url);
  const scope = workspaceScope(auth.principal, url.searchParams.get("brandId") ?? url.searchParams.get("workspaceId"));
  if (scope === "__denied__") return jsonDenied();

  const brands = await prisma.workspace.findMany({
    where: scope && scope !== "__none__" ? { id: scope } : scope === "__none__" ? { id: "__none__" } : undefined,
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
      plan: brand.billingAccount.plan,
      status: brand.billingAccount.status,
      owner: brand.billingAccount.owner.email,
      accounts: brand._count.accounts,
      posts: brand._count.posts,
      members: brand._count.members,
      createdAt: brand.createdAt,
    })),
  });
}

function jsonDenied() {
  return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
}
