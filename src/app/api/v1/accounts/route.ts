import { corsPreflight } from "@/lib/api-auth";
import { jsonError, jsonOk, requireApiAuth, workspaceFilter, workspaceWhere } from "@/lib/api-auth";
import { currentProblem } from "@/lib/account-health";
import { prisma } from "@/lib/db";
import { withApi } from "@/lib/api-error";

export const dynamic = "force-dynamic";

export const GET = withApi(async (request: Request) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const url = new URL(request.url);
  const platformRaw = (url.searchParams.get("platform") ?? "").toUpperCase();
  const platform = ["INSTAGRAM","FACEBOOK","TIKTOK","TIKTOK_BUSINESS","LINKEDIN","X","YOUTUBE","THREADS","PINTEREST","BLUESKY","QUORA"].includes(platformRaw) ? platformRaw : null;
  const filter = workspaceFilter(auth.principal, url.searchParams.get("brandId") ?? url.searchParams.get("workspaceId"));
  if ("error" in filter) return jsonError("forbidden", 403);

  const accounts = await prisma.socialAccount.findMany({
    where: { ...workspaceWhere(filter), ...(platform ? { platform: platform as never } : {}) },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      workspaceId: true,
      platform: true,
      username: true,
      displayName: true,
      health: true,
      healthDetail: true,
      loginFailedAt: true,
      loginFailedReason: true,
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
      // login: reconnect it. locked: unlock it on the network. Null when the network accepts its posts.
      problem: currentProblem(account),
      loginFailedAt: account.loginFailedAt,
      connectedAt: account.connectedAt,
      disconnected: Boolean(account.disconnectedAt),
    })),
  });
});

export const OPTIONS = corsPreflight;
