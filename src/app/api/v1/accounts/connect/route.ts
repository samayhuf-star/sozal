import { corsPreflight } from "@/lib/api-auth";
import { jsonError, jsonOk, requireApiAuth, workspaceScope } from "@/lib/api-auth";
import { prisma } from "@/lib/db";
import { appUrl } from "@/lib/env";
import { isReminderPlatform, platformById, PLATFORMS } from "@/lib/platforms";
import { postForMe, PostForMeError } from "@/lib/postforme";
import { withApi } from "@/lib/api-error";

export const dynamic = "force-dynamic";

/**
 * Start connecting a social account to a brand. Returns a Post for Me OAuth URL that a
 * person who can log in to that social account must open in a browser. After they approve,
 * call POST /api/v1/accounts/sync (or open the brand's Accounts page) to import it.
 */
export const POST = withApi(async (request: Request) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid json", 400);
  }
  const brandId = String(body.brandId ?? "");
  if (!brandId) return jsonError("brandId is required", 400);
  const scope = workspaceScope(auth.principal, brandId);
  if (scope === "__denied__" || scope === "__none__") return jsonError("forbidden", 403);
  const platform = platformById(String(body.platform ?? "").toUpperCase());
  if (!platform) return jsonError(`platform must be one of ${PLATFORMS.map((p) => p.id).join(", ")}`, 400);
  if (isReminderPlatform(platform.id)) {
    return jsonError(`${platform.label} has no login to connect. Turn it on from the brand's Accounts page; Sozal then emails each ${platform.label} post when it's due.`, 400);
  }

  const workspace = await prisma.workspace.findUnique({ where: { id: brandId } });
  if (!workspace) return jsonError("Brand not found.", 404);
  const adapter = postForMe();
  if (adapter.mode !== "live") return jsonError("Account connections are not enabled on this server.", 503);

  try {
    const { url } = await adapter.createAuthUrl({
      platform: platform.api,
      externalId: workspace.id,
      redirectUrl: `${appUrl()}/dashboard/accounts/callback`,
      forceReauth: body.forceReauth === true,
    });
    return jsonOk({ authUrl: url, platform: platform.id, brandId: workspace.id, next: "Open authUrl in a browser, approve, then POST /api/v1/accounts/sync." });
  } catch (error) {
    const status = error instanceof PostForMeError ? error.status : undefined;
    return jsonError(`Post for Me did not return an auth URL${status ? ` (${status})` : ""}.`, 502);
  }
});

export const OPTIONS = corsPreflight;
