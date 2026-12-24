import { NextResponse } from "next/server";

import { apiError, withApi } from "@/lib/api-error";
import { getCurrentUser, isSameOriginRequest, userIsAdmin } from "@/lib/auth";
import { GeminiPoolError, listGeminiKeys, resetGeminiUsage, saveGeminiKeys, testGeminiKey, type GeminiKeyInput } from "@/lib/gemini-pool";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

async function admin() {
  const user = await getCurrentUser();
  if (!user) return { error: apiError("UNAUTHENTICATED", "Sign in to manage Gemini keys.") };
  if (!userIsAdmin(user)) return { error: apiError("FORBIDDEN", "Only admins can manage Gemini keys.") };
  return { user };
}

/** Masked Gemini key pool with usage % and status. Never returns raw keys. */
export const GET = withApi(async () => {
  const a = await admin();
  if (a.error) return a.error;
  return NextResponse.json({ ok: true, keys: await listGeminiKeys() }, { headers: NO_STORE });
});

/** Save / reset / test the Gemini key pool. */
export const POST = withApi(async (request: Request) => {
  if (!isSameOriginRequest(request)) return apiError("FORBIDDEN", "Cross-site request blocked.");
  const a = await admin();
  if (a.error) return a.error;
  const body = (await request.json().catch(() => null)) as { action?: string; keys?: unknown; id?: unknown } | null;
  if (!body || typeof body !== "object") return apiError("VALIDATION", "Send JSON.");
  try {
    if (body.action === "reset") return NextResponse.json({ ok: true, keys: await resetGeminiUsage() }, { headers: NO_STORE });
    if (body.action === "test") {
      if (typeof body.id !== "string") return apiError("VALIDATION", "Pick a key to test.");
      const result = await testGeminiKey(body.id);
      return NextResponse.json({ ok: true, passed: result.ok, message: result.message, keys: await listGeminiKeys() }, { headers: NO_STORE });
    }
    if (!Array.isArray(body.keys)) return apiError("VALIDATION", "Send the list of keys.");
    const keys = await saveGeminiKeys(body.keys as GeminiKeyInput[]);
    return NextResponse.json({ ok: true, keys }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof GeminiPoolError) return apiError("VALIDATION", error.message);
    console.error("[sozal] gemini key pool save failed", error instanceof Error ? error.message : error);
    return apiError("INTERNAL", "Could not save the Gemini keys.");
  }
});
