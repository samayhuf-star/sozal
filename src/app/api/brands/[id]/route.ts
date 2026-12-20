import { NextResponse } from "next/server";

import { apiError, withApi } from "@/lib/api-error";
import { getCurrentUser, isSameOriginRequest } from "@/lib/auth";
import { readBrandForUser, updateBrandForUser } from "@/lib/brand-update";

type Context = { params: Promise<{ id: string }> };

export const dynamic = "force-dynamic";

/** One brand with its social accounts (signed-in members only). */
export const GET = withApi(async (_request: Request, context: Context) => {
  const user = await getCurrentUser();
  if (!user) return apiError("UNAUTHENTICATED", "Sign in to view this brand.");
  const { id } = await context.params;
  const found = await readBrandForUser(user.id, id);
  if (!found) return apiError("NOT_FOUND", "Brand not found.");
  return NextResponse.json({ ok: true, brand: found.brand, role: found.role, accounts: found.accounts });
});

/** Update name, description, timezone and logo (data URL, https image link, or null to remove). Brand admins only. */
export const PATCH = withApi(async (request: Request, context: Context) => {
  if (!isSameOriginRequest(request)) return apiError("FORBIDDEN", "Cross-site request blocked.");
  const user = await getCurrentUser();
  if (!user) return apiError("UNAUTHENTICATED", "Sign in to edit this brand.");
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("VALIDATION", "Send the changes as JSON.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return apiError("VALIDATION", "Send the changes as a JSON object.");
  const { id } = await context.params;
  const result = await updateBrandForUser(user.id, id, body as Record<string, unknown>);
  if (!result.ok) {
    const code = result.status === 404 ? "NOT_FOUND" : result.status === 403 ? "FORBIDDEN" : "VALIDATION";
    return apiError(code, result.error);
  }
  return NextResponse.json({ ok: true, brand: result.brand });
});
