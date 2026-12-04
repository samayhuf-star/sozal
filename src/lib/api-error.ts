import "server-only";

import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";

export const ERROR_CODES = ["UNAUTHENTICATED", "FORBIDDEN", "NOT_FOUND", "VALIDATION", "RATE_LIMITED", "UPSTREAM_FAILED", "INTERNAL"] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/** Shape every failed server action / API call returns: `{ error: { code, message, hint } }`. */
export type AppError = { code: ErrorCode | string; message: string; hint?: string | null };
export type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: AppError };

const STATUS: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION: 400,
  RATE_LIMITED: 429,
  UPSTREAM_FAILED: 502,
  INTERNAL: 500,
};

export class ApiError extends Error {
  code: ErrorCode;
  hint: string | null;
  status: number;
  constructor(code: ErrorCode, message: string, hint?: string | null, status?: number) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.hint = hint ?? null;
    this.status = status ?? STATUS[code];
  }
}

export function apiError(code: ErrorCode, message: string, hint?: string | null, status?: number) {
  return NextResponse.json({ error: { code, message, hint: hint ?? null } }, { status: status ?? STATUS[code] });
}

/** Turn anything thrown into a safe, user-facing AppError (no stack traces, no secrets). */
export function toAppError(error: unknown): AppError & { status: number } {
  if (error instanceof ApiError) return { code: error.code, message: error.message, hint: error.hint, status: error.status };
  if (error instanceof ZodError) {
    const first = error.issues[0];
    return { code: "VALIDATION", message: first ? `${first.path.join(".") || "input"}: ${first.message}` : "The request is not valid.", hint: "Check the fields and try again.", status: 400 };
  }
  if (error instanceof SyntaxError) return { code: "VALIDATION", message: "The request body is not valid JSON.", hint: null, status: 400 };
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2025") return { code: "NOT_FOUND", message: "That item doesn't exist any more.", hint: "Refresh and try again.", status: 404 };
    if (error.code === "P2002") return { code: "VALIDATION", message: "That already exists.", hint: "Use a different value.", status: 409 };
    if (error.code === "P2003") return { code: "VALIDATION", message: "A related item is missing.", hint: "Refresh and try again.", status: 400 };
    return { code: "INTERNAL", message: "The database couldn't complete this request.", hint: "Try again in a moment.", status: 500 };
  }
  if (error instanceof Prisma.PrismaClientInitializationError) {
    return { code: "INTERNAL", message: "The database is not reachable right now.", hint: "Try again in a moment.", status: 503 };
  }
  if (error instanceof Error && error.name === "PostForMeError") {
    return { code: "UPSTREAM_FAILED", message: "Post for Me didn't accept the request.", hint: error.message.slice(0, 200), status: 502 };
  }
  return { code: "INTERNAL", message: "Something went wrong on our side.", hint: "Try again. If it keeps happening, contact support with the request id.", status: 500 };
}

/** Error result for server actions: `{ ok: false, error: { code, message, hint } }`. */
export function actionError(code: ErrorCode | string, message: string, hint?: string | null) {
  return { ok: false as const, error: { code, message, hint: hint ?? null } };
}

/** Run a server action body, converting anything thrown into an `{ ok: false, error }` result. */
export async function safeAction<T extends { ok: boolean }>(name: string, run: () => Promise<T>): Promise<T | ReturnType<typeof actionError>> {
  try {
    return await run();
  } catch (error) {
    // redirect()/notFound() from next/navigation throw special errors that must propagate.
    if (error && typeof error === "object" && "digest" in error && typeof (error as { digest?: unknown }).digest === "string" && /^NEXT_/.test((error as { digest: string }).digest)) throw error;
    const requestId = randomUUID().slice(0, 8);
    const safe = toAppError(error);
    console.error(`[sozal] action ${name} failed (ref ${requestId})`, error instanceof Error ? error.message : error);
    return actionError(safe.code, safe.message, safe.code === "INTERNAL" ? `Reference ${requestId}. ${safe.hint ?? ""}`.trim() : safe.hint);
  }
}

// Route handlers receive (request, context) where context.params is a Promise in this Next version.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RouteHandler<C = any> = (request: Request, context: C) => Promise<Response> | Response;

/**
 * Wrap a route handler: catches anything thrown, logs it server-side with a request id and
 * returns `{ error: { code, message, hint, requestId } }`. Success responses pass through untouched.
 */
export function withApi<C>(handler: RouteHandler<C>): (request: Request, context: C) => Promise<Response> {
  return async (request, context) => {
    const requestId = request.headers.get("x-request-id")?.slice(0, 64) || randomUUID();
    try {
      const response = await handler(request, context);
      return response;
    } catch (error) {
      if (error && typeof error === "object" && "digest" in error && typeof (error as { digest?: unknown }).digest === "string" && /^NEXT_/.test((error as { digest: string }).digest)) throw error;
      const safe = toAppError(error);
      const path = (() => {
        try {
          return new URL(request.url).pathname;
        } catch {
          return "?";
        }
      })();
      console.error(`[sozal] api ${request.method} ${path} failed (request ${requestId})`, error instanceof Error ? `${error.name}: ${error.message}` : error);
      return NextResponse.json(
        { error: { code: safe.code, message: safe.message, hint: safe.hint ?? null, requestId } },
        { status: safe.status, headers: { "x-request-id": requestId } },
      );
    }
  };
}
