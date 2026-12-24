import "server-only";

import { API_TOKEN_SCOPES, generateApiToken, type ApiTokenScope } from "@/lib/api-auth";
import { prisma } from "@/lib/db";

export const MAX_ACTIVE_TOKENS = 25;

const SELECT = {
  id: true,
  name: true,
  tokenPrefix: true,
  workspaceId: true,
  scopes: true,
  lastUsedAt: true,
  expiresAt: true,
  revokedAt: true,
  createdAt: true,
  workspace: { select: { name: true } },
} as const;

type Row = {
  id: string;
  name: string;
  tokenPrefix: string;
  workspaceId: string | null;
  scopes: string[];
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  workspace: { name: string } | null;
};

export function presentToken(row: Row) {
  const status = row.revokedAt ? "revoked" : row.expiresAt && row.expiresAt.getTime() <= Date.now() ? "expired" : "active";
  return {
    id: row.id,
    name: row.name,
    tokenPrefix: row.tokenPrefix,
    workspaceId: row.workspaceId,
    workspaceName: row.workspace?.name ?? null,
    scopes: row.scopes,
    status,
    lastUsedAt: row.lastUsedAt,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt,
    createdAt: row.createdAt,
  };
}

export async function listApiTokens(userId: string) {
  const rows = await prisma.apiToken.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, select: SELECT });
  return rows.map(presentToken);
}

export const EXPIRY_DAYS: Record<string, number | null> = { never: null, "30d": 30, "90d": 90, "1y": 365 };

export async function createApiToken(userId: string, body: Record<string, unknown>) {
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
  if (!name) return { ok: false as const, status: 400, error: "Give the token a name." };

  const workspaceId = typeof body.workspaceId === "string" && body.workspaceId && body.workspaceId !== "all" ? body.workspaceId : null;
  if (workspaceId) {
    const member = await prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId } }, select: { id: true } });
    if (!member) return { ok: false as const, status: 403, error: "You are not a member of that brand." };
  }

  const rawScopes = Array.isArray(body.scopes) ? body.scopes.map(String) : ["read"];
  const scopes = [...new Set(rawScopes.filter((s): s is ApiTokenScope => (API_TOKEN_SCOPES as readonly string[]).includes(s)))];
  if (scopes.length === 0) return { ok: false as const, status: 400, error: "Choose at least one scope: read or write." };

  let expiresAt: Date | null = null;
  if (typeof body.expiresAt === "string" && body.expiresAt) {
    const d = new Date(body.expiresAt);
    if (Number.isNaN(d.getTime()) || d.getTime() <= Date.now()) return { ok: false as const, status: 400, error: "Expiration must be a future date." };
    expiresAt = d;
  } else {
    const key = typeof body.expiresIn === "string" ? body.expiresIn : "never";
    if (!(key in EXPIRY_DAYS)) return { ok: false as const, status: 400, error: "Expiration must be never, 30d, 90d or 1y." };
    const days = EXPIRY_DAYS[key];
    if (days) expiresAt = new Date(Date.now() + days * 86_400_000);
  }

  const active = await prisma.apiToken.count({ where: { userId, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } });
  if (active >= MAX_ACTIVE_TOKENS) return { ok: false as const, status: 400, error: "You already have " + MAX_ACTIVE_TOKENS + " active tokens. Revoke one first." };

  const { token, tokenPrefix, tokenHash } = generateApiToken();
  const row = await prisma.apiToken.create({
    data: { userId, workspaceId, name, tokenPrefix, tokenHash, scopes, expiresAt },
    select: SELECT,
  });
  return { ok: true as const, token, record: presentToken(row) };
}

export async function revokeApiToken(userId: string, id: string) {
  const row = await prisma.apiToken.findFirst({ where: { id, userId }, select: { id: true, revokedAt: true } });
  if (!row) return { ok: false as const, status: 404, error: "Token not found." };
  if (!row.revokedAt) await prisma.apiToken.update({ where: { id: row.id }, data: { revokedAt: new Date() } });
  const fresh = await prisma.apiToken.findUniqueOrThrow({ where: { id: row.id }, select: SELECT });
  return { ok: true as const, record: presentToken(fresh) };
}
