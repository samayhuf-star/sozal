import { corsPreflight } from "@/lib/api-auth";
import { jsonError, jsonOk, requireApiAuth } from "@/lib/api-auth";
import { prisma } from "@/lib/db";
import { presentBilling } from "@/lib/entitlements";
import { withApi } from "@/lib/api-error";

export const dynamic = "force-dynamic";

export const GET = withApi(async (request: Request) => {
  const auth = await requireApiAuth(request, { superadmin: true });
  if ("error" in auth) return auth.error;
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  const users = await prisma.user.findMany({
    where: q
      ? { OR: [{ email: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }] }
      : undefined,
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      billing: { select: { plan: true, status: true, trialEndsAt: true } },
      _count: { select: { memberships: true } },
    },
  });
  return jsonOk({
    users: users.map((user) => ({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.platformRole,
      plan: user.billing ? presentBilling(user.billing.plan).plan : null,
      billingStatus: user.billing ? presentBilling(user.billing.plan).billingStatus : null,
      trialEndsAt: null,
      brands: user._count.memberships,
      suspended: Boolean(user.suspendedAt),
      createdAt: user.createdAt,
    })),
  });
});

export const POST = withApi(async (request: Request) => {
  const auth = await requireApiAuth(request, { superadmin: true });
  if ("error" in auth) return auth.error;
  // Use the shared op directly: the server action version requires a browser admin session.
  const { createAdminUser } = await import("@/lib/admin-ops");
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid json", 400);
  }
  const result = await createAdminUser({
    email: String(body.email ?? ""),
    name: typeof body.name === "string" ? body.name : "",
    role: String(body.role ?? "USER"),
    plan: String(body.plan ?? "ENTERPRISE"),
  });
  if (!result.ok) return jsonError(result.error, 400);
  return jsonOk({ user: result.user }, 201);
});

export const OPTIONS = corsPreflight;
