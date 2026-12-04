"use client";

import { toast } from "sonner";

type ErrorShape = { code?: string; message: string; hint?: string | null };
type Result = { ok: boolean; error?: string | ErrorShape | null; message?: string | null } | void | undefined | null;

function errorOf(result: Result): ErrorShape | null {
  if (!result || result.ok) return null;
  const error = result.error;
  if (!error) return { message: "That didn't work." };
  return typeof error === "string" ? { message: error } : error;
}

/**
 * Run a server action with loading / success / error toasts.
 * Understands `{ ok: true }`, `{ ok: false, error: "text" }` and `{ ok: false, error: { code, message, hint } }`.
 * Returns the action's result (or null when it threw).
 */
export async function runAction<R extends Result>(
  promise: Promise<R> | (() => Promise<R>),
  labels: { loading?: string; success: string | ((result: R) => string); error?: string },
): Promise<R | null> {
  const id = labels.loading ? toast.loading(labels.loading) : undefined;
  try {
    const result = await (typeof promise === "function" ? promise() : promise);
    const failure = errorOf(result);
    if (failure) {
      toast.error(labels.error ? `${labels.error}: ${failure.message}` : failure.message, { id, description: failure.hint ?? undefined });
    } else {
      const text = typeof labels.success === "function" ? labels.success(result) : labels.success;
      toast.success(text, { id });
    }
    return result;
  } catch (error) {
    // Re-throw Next.js navigation signals (redirect inside an action).
    if (error && typeof error === "object" && "digest" in error && String((error as { digest?: unknown }).digest).startsWith("NEXT_")) {
      if (id !== undefined) toast.dismiss(id);
      throw error;
    }
    toast.error(labels.error ?? "Something went wrong", { id, description: "Check your connection and try again." });
    return null;
  }
}

/** Hook form for components that prefer it. */
export function useActionToast() {
  return runAction;
}

/** Message text from either error shape (`"text"` or `{ message }`). */
export function errorMessage(error: string | ErrorShape | null | undefined, fallback = "That didn't work.") {
  if (!error) return fallback;
  return typeof error === "string" ? error : error.message || fallback;
}
