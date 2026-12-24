import { corsPreflight } from "@/lib/api-auth";
import { jsonError, jsonOk, requireApiAuth, workspaceScope } from "@/lib/api-auth";
import { syncWorkspaceAccounts } from "@/lib/sync-accounts";
import { withApi } from "@/lib/api-error";

export const dynamic = "force-dynamic";

/** Pull this brand's accounts from Post for Me (imports newly connected ones, refreshes health). */
export const POST = withApi(async (request: Request) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const brandId = String(body.brandId ?? new URL(request.url).searchParams.get("brandId") ?? "");
  if (!brandId) return jsonError("brandId is required", 400);
  const scope = workspaceScope(auth.principal, brandId);
  if (scope === "__denied__" || scope === "__none__") return jsonError("forbidden", 403);
  try {
    const result = await syncWorkspaceAccounts(brandId);
    return jsonOk({ result });
  } catch {
    return jsonError("Sync with Post for Me failed. Try again.", 502);
  }
});

export const OPTIONS = corsPreflight;
