import "server-only";

import { NextResponse } from "next/server";
import type { ApiKeyScope } from "@prisma/client";

import { createHash, randomBytes, timingSafeEqual } from "crypto";

import { isEmailAllowed } from "@/lib/allowlist";
import { audit } from "@/lib/audit";
import { hashValue } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";

const lastAudit = new Map<string, number>();

export type ApiPrincipal = {
  source: "env" | "key" | "token";
  scope: ApiKeyScope;
  superadmin: boolean;
  workspaceId: string | null;
  tokenId: string | null;
  name: string;
  prefix: string | null;
  /** Personal API tokens (source "token"): the owning user. */
  userId?: string | null;
  /** Personal API tokens: every brand id the token may touch. */
  workspaceIds?: string[];
  /** Personal API tokens: "read" and/or "write". */
  scopes?: string[];
  expiresAt?: Date | null;
};

/** CORS for the public API so external apps can call it from a browser. Tokens travel in headers, never cookies. */
export const API_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, X-API-Key",
  "Access-Control-Max-Age": "86400",
};

export function withCors<T extends Response>(response: T): T {
  for (const [key, value] of Object.entries(API_CORS_HEADERS)) response.headers.set(key, value);
  return response;
}

/** Shared OPTIONS preflight handler for /api/v1/* routes. */
export function corsPreflight() {
  return new NextResponse(null, { status: 204, headers: API_CORS_HEADERS });
}

export function parseBearer(header: string | null) {
  if (!header) return null;
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = m?.[1]?.trim();
  return token || null;
}

/** Bearer token, or the X-API-Key header as a fallback. */
export function readRequestToken(request: Request) {
  return parseBearer(request.headers.get("authorization")) ?? (request.headers.get("x-api-key")?.trim() || null);
}

function tokenMatches(headerToken: string, expected: string | undefined) {
  if (!expected || expected.length < 24) return false;
  const a = Buffer.from(headerToken);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function envSuperadminTokens() {
  return [
    env("SOZAL_SUPERADMIN_TOKEN"),
    env("INTERNAL_PROVISION_TOKEN"),
    env("INTERNAL_RECONCILE_TOKEN"),
  ];
}

export function envTokenOk(token: string) {
  return envSuperadminTokens().some((expected) => tokenMatches(token, expected));
}

// ---- Personal API tokens (Settings -> API Integrations) ----

export const PERSONAL_TOKEN_PREFIX = "szl_live_";
export const API_TOKEN_SCOPES = ["read", "write"] as const;
export type ApiTokenScope = (typeof API_TOKEN_SCOPES)[number];

/** SHA-256 hex digest of the raw token (what is stored). */
export function hashApiToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/** New random token: szl_live_ + 32 random bytes (base64url). Returned once; only its hash is stored. */
export function generateApiToken() {
  const token = PERSONAL_TOKEN_PREFIX + randomBytes(32).toString("base64url");
  return { token, tokenPrefix: token.slice(0, PERSONAL_TOKEN_PREFIX.length + 6), tokenHash: hashApiToken(token) };
}

export function isPersonalToken(token: string) {
  return token.startsWith(PERSONAL_TOKEN_PREFIX);
}

async function authenticatePersonalToken(token: string): Promise<ApiPrincipal | null> {
  const row = await prisma.apiToken.findUnique({
    where: { tokenHash: hashApiToken(token) },
    include: { user: { select: { id: true, email: true, suspendedAt: true } } },
  });
  if (!row || row.revokedAt) return null;
  if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) return null;
  if (!row.user || row.user.suspendedAt || !isEmailAllowed(row.user.email)) return null;

  const memberships = await prisma.workspaceMember.findMany({
    where: { userId: row.userId, ...(row.workspaceId ? { workspaceId: row.workspaceId } : {}) },
    select: { workspaceId: true },
  });
  const scopes = row.scopes.filter((s): s is ApiTokenScope => (API_TOKEN_SCOPES as readonly string[]).includes(s));
  return {
    source: "token",
    scope: "WORKSPACE",
    superadmin: false,
    workspaceId: row.workspaceId,
    tokenId: row.id,
    name: row.name,
    prefix: row.tokenPrefix,
    userId: row.userId,
    workspaceIds: memberships.map((m) => m.workspaceId),
    scopes: scopes.length ? scopes : ["read"],
    expiresAt: row.expiresAt,
  };
}

async function touchAndAudit(principal: ApiPrincipal, request: Request, forceAudit: boolean) {
  const method = request.method.toUpperCase();
  const path = new URL(request.url).pathname;
  if (principal.tokenId && principal.source === "token") {
    // Asynchronous: never block the response on the last-used stamp.
    void prisma.apiToken.update({ where: { id: principal.tokenId }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
  } else if (principal.tokenId) {
    await prisma.apiKey.update({
      where: { id: principal.tokenId },
      data: { lastUsedAt: new Date() },
    }).catch(() => undefined);
  }
  const write = !["GET", "HEAD", "OPTIONS"].includes(method);
  const key = `${principal.tokenId ?? principal.name}:${path}:${method}`;
  const now = Date.now();
  const prev = lastAudit.get(key) ?? 0;
  if (forceAudit || write || now - prev > 5 * 60 * 1000) {
    lastAudit.set(key, now);
    await audit({
      actorId: principal.source === "token" ? principal.userId ?? null : null,
      action: write ? "api.token.write" : "api.token.use",
      entityType: principal.source === "token" ? "api_token" : "api_key",
      entityId: principal.tokenId,
      metadata: { source: principal.source, name: principal.name, scope: principal.scope, method, path },
    }).catch(() => undefined);
  }
}

export async function authenticateApiRequest(request: Request): Promise<ApiPrincipal | null> {
  const token = readRequestToken(request);
  if (!token) return null;

  if (envTokenOk(token)) {
    const principal: ApiPrincipal = {
      source: "env",
      scope: "SUPERADMIN",
      superadmin: true,
      workspaceId: null,
      tokenId: null,
      name: "bootstrap-superadmin",
      prefix: null,
    };
    await touchAndAudit(principal, request, false);
    return principal;
  }

  if (isPersonalToken(token)) {
    const principal = await authenticatePersonalToken(token);
    if (principal) await touchAndAudit(principal, request, false);
    return principal;
  }

  const key = await prisma.apiKey.findUnique({ where: { hashedKey: hashValue(token) } });
  if (!key || key.revokedAt) return null;
  if (key.scope === "WORKSPACE" && !key.workspaceId) return null;
  if (key.createdById) {
    const creator = await prisma.user.findUnique({ where: { id: key.createdById }, select: { email: true, suspendedAt: true } });
    if (!creator || creator.suspendedAt || !isEmailAllowed(creator.email)) return null;
  }
  const principal: ApiPrincipal = {
    source: "key",
    scope: key.scope,
    superadmin: key.scope === "SUPERADMIN",
    workspaceId: key.workspaceId,
    tokenId: key.id,
    name: key.name,
    prefix: key.prefix,
  };
  await touchAndAudit(principal, request, false);
  return principal;
}

export async function requireApiAuth(
  request: Request,
  opts?: { superadmin?: boolean },
): Promise<{ error: NextResponse } | { principal: ApiPrincipal }> {
  const principal = await authenticateApiRequest(request);
  if (!principal) {
    return { error: withCors(NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })) };
  }
  if (opts?.superadmin && !principal.superadmin) {
    return { error: withCors(NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 })) };
  }
  if (principal.source === "token") {
    const method = request.method.toUpperCase();
    const needsWrite = !["GET", "HEAD", "OPTIONS"].includes(method);
    const scopes = principal.scopes ?? ["read"];
    if (needsWrite && !scopes.includes("write")) {
      return { error: withCors(NextResponse.json({ ok: false, error: "This token is read-only. Create a token with the write scope." }, { status: 403 })) };
    }
    if (!needsWrite && !scopes.includes("read") && !scopes.includes("write")) {
      return { error: withCors(NextResponse.json({ ok: false, error: "This token has no read scope." }, { status: 403 })) };
    }
  }
  return { principal };
}

export function workspaceScope(principal: ApiPrincipal, requestedId?: string | null) {
  if (principal.superadmin) return requestedId ?? null;
  if (principal.source === "token") {
    const allowed = principal.workspaceIds ?? [];
    if (requestedId) return allowed.includes(requestedId) ? requestedId : "__denied__";
    if (allowed.length === 0) return "__none__";
    if (allowed.length === 1) return allowed[0];
    // Several brands: list endpoints use workspaceFilter(); single-brand writes must name the brand.
    return "__multi__";
  }
  if (!principal.workspaceId) return "__none__";
  if (requestedId && requestedId !== principal.workspaceId) return "__denied__";
  return principal.workspaceId;
}

/**
 * Brand filter for list endpoints. `ids === null` means every brand (superadmin keys only).
 */
export function workspaceFilter(
  principal: ApiPrincipal,
  requestedId?: string | null,
): { error: "forbidden" } | { ids: string[] | null } {
  const scope = workspaceScope(principal, requestedId);
  if (scope === "__denied__") return { error: "forbidden" };
  if (scope === "__none__") return { ids: [] };
  if (scope === "__multi__") return { ids: principal.workspaceIds ?? [] };
  if (scope === null) return { ids: null };
  return { ids: [scope] };
}

/** Prisma `where` fragment for a workspaceFilter result, for models keyed by workspaceId. */
export function workspaceWhere(filter: { ids: string[] | null }) {
  return filter.ids === null ? {} : { workspaceId: { in: filter.ids } };
}

/** True when the principal may act on this brand. */
export function canAccessWorkspace(principal: ApiPrincipal, workspaceId: string) {
  const scope = workspaceScope(principal, workspaceId);
  return scope !== "__denied__" && scope !== "__none__";
}

export function jsonOk(data: Record<string, unknown>, status = 200) {
  return withCors(NextResponse.json({ ok: true, ...data }, { status }));
}

export function jsonError(error: string, status: number) {
  return withCors(NextResponse.json({ ok: false, error }, { status }));
}
