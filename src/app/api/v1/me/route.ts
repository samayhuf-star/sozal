import { jsonOk, requireApiAuth } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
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
}
