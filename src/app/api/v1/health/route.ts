import { authenticateApiRequest, corsPreflight, jsonOk } from "@/lib/api-auth";
import { withApi } from "@/lib/api-error";

export const dynamic = "force-dynamic";

/** Public API availability. Without a token it only says the API is up; with a valid token it describes the token. */
export const GET = withApi(async (request: Request) => {
  const hasCredential = Boolean(request.headers.get("authorization") || request.headers.get("x-api-key"));
  const principal = hasCredential ? await authenticateApiRequest(request) : null;
  if (!principal) {
    return jsonOk({ status: "ok", api: "sozal-v1", time: new Date().toISOString(), authenticated: false });
  }
  const brands = principal.source === "token" ? (principal.workspaceIds ?? []).length : principal.superadmin ? null : principal.workspaceId ? 1 : 0;
  return jsonOk({
    status: "ok",
    api: "sozal-v1",
    time: new Date().toISOString(),
    authenticated: true,
    token: {
      type: principal.source === "token" ? "personal" : principal.superadmin ? "superadmin" : "brand",
      name: principal.name,
      prefix: principal.prefix,
      scopes: principal.source === "token" ? principal.scopes ?? ["read"] : ["read", "write"],
      brandId: principal.workspaceId,
      accessibleBrands: brands,
      expiresAt: principal.expiresAt ?? null,
    },
  });
});

export const OPTIONS = corsPreflight;
