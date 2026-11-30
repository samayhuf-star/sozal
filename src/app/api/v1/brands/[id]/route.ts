import { jsonError, jsonOk, requireApiAuth, workspaceScope } from "@/lib/api-auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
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
      plan: brand.billingAccount.plan,
      status: brand.billingAccount.status,
      owner: brand.billingAccount.owner.email,
      members: brand.members.map((m) => ({ email: m.user.email, name: m.user.name, role: m.role })),
      accounts: brand.accounts,
    },
  });
}
