import "server-only";

import { NextResponse } from "next/server";
import type { ApiKeyScope } from "@prisma/client";

import { timingSafeEqual } from "crypto";

import { isEmailAllowed } from "@/lib/allowlist";
import { audit } from "@/lib/audit";
import { hashValue } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";

const lastAudit = new Map<string, number>();

export type ApiPrincipal = {
  source: "env" | "key";
  scope: ApiKeyScope;
  superadmin: boolean;
  workspaceId: string | null;
  tokenId: string | null;
  name: string;
  prefix: string | null;
};

export function parseBearer(header: string | null) {
  if (!header) return null;
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = m?.[1]?.trim();
  return token || null;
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

async function touchAndAudit(principal: ApiPrincipal, request: Request, forceAudit: boolean) {
  const method = request.method.toUpperCase();
  const path = new URL(request.url).pathname;
  if (principal.tokenId) {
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
      actorId: null,
      action: write ? "api.token.write" : "api.token.use",
      entityType: "api_key",
      entityId: principal.tokenId,
      metadata: { source: principal.source, name: principal.name, scope: principal.scope, method, path },
    }).catch(() => undefined);
  }
}

export async function authenticateApiRequest(request: Request): Promise<ApiPrincipal | null> {
  const token = parseBearer(request.headers.get("authorization"));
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
    return { error: NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 }) };
  }
  if (opts?.superadmin && !principal.superadmin) {
    return { error: NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 }) };
  }
  return { principal };
}

export function workspaceScope(principal: ApiPrincipal, requestedId?: string | null) {
  if (principal.superadmin) return requestedId ?? null;
  if (!principal.workspaceId) return "__none__";
  if (requestedId && requestedId !== principal.workspaceId) return "__denied__";
  return principal.workspaceId;
}

export function jsonOk(data: Record<string, unknown>, status = 200) {
  return NextResponse.json({ ok: true, ...data }, { status });
}

export function jsonError(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}
