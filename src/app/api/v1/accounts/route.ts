import { jsonError, jsonOk, requireApiAuth, workspaceScope } from "@/lib/api-auth";
import { prisma } from "@/lib/db";
import { withApi } from "@/lib/api-error";

export const dynamic = "force-dynamic";

export const GET = withApi(async (request: Request) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const url = new URL(request.url);
  const scope = workspaceScope(auth.principal, url.searchParams.get("brandId") ?? url.searchParams.get("workspaceId"));
  if (scope === "__denied__") return jsonError("forbidden", 403);
  if (scope === "__none__") return jsonOk({ accounts: [] });

  const accounts = await prisma.socialAccount.findMany({
    where: scope ? { workspaceId: scope } : undefined,
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      workspaceId: true,
      platform: true,
      username: true,
      displayName: true,
      health: true,
      healthDetail: true,
      connectedAt: true,
      disconnectedAt: true,
      workspace: { select: { name: true, slug: true } },
    },
  });
  return jsonOk({
    accounts: accounts.map((account) => ({
      id: account.id,
      brandId: account.workspaceId,
      brand: account.workspace.name,
      slug: account.workspace.slug,
      platform: account.platform,
      username: account.username,
      displayName: account.displayName,
      health: account.health,
      healthDetail: account.healthDetail,
      connectedAt: account.connectedAt,
      disconnected: Boolean(account.disconnectedAt),
    })),
  });
});
