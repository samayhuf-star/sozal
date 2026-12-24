import "server-only";

import { jsonError, requireApiAuth } from "@/lib/api-auth";
import { principalIsAdmin } from "@/lib/api-permissions";

/** Marketing schedule writes: write scope (checked by requireApiAuth) and a Sozal admin's token, like the YouTube Schedule. */
export async function requireMarketingWriter(request: Request) {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth;
  if (!(await principalIsAdmin(auth.principal))) return { error: jsonError("Only a Sozal admin's token can change the Content Marketing Schedule.", 403) };
  return auth;
}

export async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json();
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
