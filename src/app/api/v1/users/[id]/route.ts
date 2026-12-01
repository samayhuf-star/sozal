import { jsonError, jsonOk, requireApiAuth } from "@/lib/api-auth";
import { deleteAdminUser, updateAdminUser } from "@/lib/admin-ops";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, { superadmin: true });
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  const user = await prisma.user.findUnique({
    where: { id },
    include: {
      billing: { select: { plan: true, status: true, trialEndsAt: true, internal: true } },
      memberships: { select: { role: true, workspace: { select: { id: true, name: true, slug: true } } } },
    },
  });
  if (!user) return jsonError("User not found.", 404);
  return jsonOk({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.platformRole,
      plan: user.billing?.plan ?? null,
      billingStatus: user.billing?.status ?? null,
      trialEndsAt: user.billing?.trialEndsAt ?? null,
      suspended: Boolean(user.suspendedAt),
      createdAt: user.createdAt,
      brands: user.memberships.map((m) => ({ id: m.workspace.id, name: m.workspace.name, slug: m.workspace.slug, role: m.role })),
    },
  });
}

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, { superadmin: true });
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid json", 400);
  }
  const result = await updateAdminUser({
    userId: id,
    name: typeof body.name === "string" ? body.name : undefined,
    role: typeof body.role === "string" ? body.role : undefined,
    plan: typeof body.plan === "string" ? body.plan : undefined,
    suspended: typeof body.suspended === "boolean" ? body.suspended : undefined,
  });
  if (!result.ok) return jsonError(result.error, 400);
  const extras = ["email", "billingStatus", "trialEndsAt", "internal"].some((k) => k in body);
  if (extras) {
    const { adminUpdateUserExtras } = await import("@/lib/admin-brand-ops");
    const more = await adminUpdateUserExtras({
      userId: id,
      email: typeof body.email === "string" ? body.email : undefined,
      billingStatus: typeof body.billingStatus === "string" ? body.billingStatus : undefined,
      trialEndsAt: body.trialEndsAt === null ? null : typeof body.trialEndsAt === "string" ? body.trialEndsAt : undefined,
      internal: typeof body.internal === "boolean" ? body.internal : undefined,
      actorId: null,
    });
    if (!more.ok) return jsonError(more.error, more.status);
  }
  if (body.revokeSessions === true) {
    const { adminRevokeSessions } = await import("@/lib/admin-brand-ops");
    await adminRevokeSessions({ userId: id, actorId: null });
  }
  if (extras || body.revokeSessions === true) {
    const fresh = await prisma.user.findUnique({ where: { id }, include: { billing: true } });
    return jsonOk({
      user: fresh && {
        id: fresh.id,
        email: fresh.email,
        name: fresh.name,
        role: fresh.platformRole,
        plan: fresh.billing?.plan ?? null,
        billingStatus: fresh.billing?.status ?? null,
        trialEndsAt: fresh.billing?.trialEndsAt ?? null,
        internal: Boolean(fresh.billing?.internal),
        suspended: Boolean(fresh.suspendedAt),
        createdAt: fresh.createdAt,
      },
    });
  }
  return jsonOk({ user: result.user });
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, { superadmin: true });
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  const url = new URL(request.url);
  let confirmEmail = url.searchParams.get("confirmEmail") ?? "";
  if (!confirmEmail) {
    try {
      const body = await request.json();
      confirmEmail = String((body as { confirmEmail?: string }).confirmEmail ?? "");
    } catch {
      confirmEmail = "";
    }
  }
  const result = await deleteAdminUser({ userId: id, confirmEmail });
  if (!result.ok) return jsonError(result.error, 400);
  return jsonOk({ deleted: true, id });
}
