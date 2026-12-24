import { corsPreflight } from "@/lib/api-auth";
import { jsonOk, requireApiAuth } from "@/lib/api-auth";
import { withApi } from "@/lib/api-error";

export const dynamic = "force-dynamic";

export const GET = withApi(async (request: Request) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const { principal } = auth;
  return jsonOk({
    actor: {
      source: principal.source,
      name: principal.name,
      scope: principal.scope,
      superadmin: principal.superadmin,
      workspaceId: principal.workspaceId,
      prefix: principal.prefix,
    },
  });
});

export const OPTIONS = corsPreflight;
