import { corsPreflight } from "@/lib/api-auth";
import { jsonError, jsonOk, requireApiAuth, workspaceScope } from "@/lib/api-auth";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { postForMe } from "@/lib/postforme";
import { withApi } from "@/lib/api-error";

export const dynamic = "force-dynamic";

/** Disconnect a social account from its brand (also revokes it at Post for Me). */
export const DELETE = withApi(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  const account = await prisma.socialAccount.findUnique({ where: { id } });
  if (!account) return jsonError("Account not found.", 404);
  const scope = workspaceScope(auth.principal, account.workspaceId);
  if (scope === "__denied__" || scope === "__none__") return jsonError("forbidden", 403);
  if (account.postformeAccountId && postForMe().mode === "live") {
    await postForMe().disconnectAccount(account.postformeAccountId);
  }
  await prisma.socialAccount.update({
    where: { id: account.id },
    data: { health: "DISCONNECTED", disconnectedAt: new Date(), healthDetail: "Disconnected via API" },
  });
  await audit({ actorId: null, action: "api.account.disconnect", entityType: "social_account", entityId: account.id, metadata: { token: auth.principal.name } });
  return jsonOk({ disconnected: true, id: account.id });
});

export const OPTIONS = corsPreflight;
