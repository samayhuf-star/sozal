import "server-only";

import { randomUUID } from "crypto";

import { toAppError } from "@/lib/api-error";

export type Loaded<T> = { ok: true; data: T } | { ok: false; message: string; hint: string | null; reference: string };

/**
 * Wrap page data loading so a failed query renders an <InlineError /> instead of a crash.
 * redirect()/notFound() still propagate.
 */
export async function load<T>(what: string, run: () => Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, data: await run() };
  } catch (error) {
    if (error && typeof error === "object" && "digest" in error && typeof (error as { digest?: unknown }).digest === "string" && /^NEXT_/.test((error as { digest: string }).digest)) throw error;
    const reference = randomUUID().slice(0, 8);
    const safe = toAppError(error);
    console.error(`[sozal] loading ${what} failed (ref ${reference})`, error instanceof Error ? error.message : error);
    return { ok: false, message: safe.message, hint: safe.hint ?? null, reference };
  }
}
