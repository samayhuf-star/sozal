import "server-only";

import { createHash, randomBytes, randomInt, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { MemberRole, User } from "@prisma/client";

import { prisma } from "@/lib/db";
import { isEmailAllowed } from "@/lib/allowlist";
import { authSecret, embedOrigins, isAdminEmail } from "@/lib/env";

const SESSION_COOKIE = "postly_session";
const WORKSPACE_COOKIE = "postly_workspace";
const SESSION_DAYS = 30;

/**
 * When EMBED_ORIGINS is set in production, login cookies are sent inside the allowed
 * dashboard frame too: SameSite=None with a Partitioned (CHIPS) cookie, so the cookie
 * only ever lives in that one top-level site's partition. Otherwise they stay SameSite=Lax.
 */
function embedCookies() {
  return process.env.NODE_ENV === "production" && embedOrigins().length > 0;
}

function cookieOptions(maxAge: number) {
  const embed = embedCookies();
  return {
    httpOnly: true,
    sameSite: embed ? ("none" as const) : ("lax" as const),
    secure: process.env.NODE_ENV === "production",
    ...(embed ? { partitioned: true } : {}),
    path: "/",
    maxAge,
  };
}

/** Rejects cross-site browser requests to cookie-authenticated API routes. */
export function isSameOriginRequest(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  const hosts = [request.headers.get("x-forwarded-host"), request.headers.get("host"), new URL(request.url).host]
    .flatMap((value) => (value ?? "").split(","))
    .map((value) => value.trim())
    .filter(Boolean);
  return hosts.includes(originHost);
}

export function hashValue(value: string) {
  return createHash("sha256").update(`${authSecret()}:${value}`).digest("hex");
}

export function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function newOtpCode() {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

export function newToken() {
  return randomBytes(32).toString("base64url");
}

export async function setSessionCookie(token: string) {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, cookieOptions(60 * 60 * 24 * SESSION_DAYS));
}

export async function clearSessionCookie() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  if (embedCookies()) jar.set(SESSION_COOKIE, "", cookieOptions(0));
}

export async function readSessionToken() {
  const jar = await cookies();
  return jar.get(SESSION_COOKIE)?.value;
}

export async function getCurrentUser(): Promise<User | null> {
  const token = await readSessionToken();
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashValue(token) },
    include: { user: true },
  });
  if (!session || session.expiresAt < new Date()) return null;
  if (session.user.suspendedAt) return null;
  if (!isEmailAllowed(session.user.email)) return null;
  return session.user;
}

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function workspaceCookie() {
  const jar = await cookies();
  return jar.get(WORKSPACE_COOKIE)?.value;
}

export async function setWorkspaceCookie(workspaceId: string) {
  const jar = await cookies();
  jar.set(WORKSPACE_COOKIE, workspaceId, cookieOptions(60 * 60 * 24 * 365));
}

const ROLE_RANK: Record<MemberRole, number> = {
  VIEWER: 0,
  EDITOR: 1,
  ADMIN: 2,
  OWNER: 3,
};

export function hasRole(role: MemberRole, minimum: MemberRole) {
  return ROLE_RANK[role] >= ROLE_RANK[minimum];
}

export async function getMemberships(userId: string) {
  return prisma.workspaceMember.findMany({
    where: { userId },
    include: { workspace: { include: { billingAccount: { include: { owner: { select: { email: true } } } } } } },
    orderBy: { createdAt: "asc" },
  });
}

export const ALL_BRANDS = "all";

export async function resolveWorkspace(userId: string) {
  const memberships = await getMemberships(userId);
  if (memberships.length === 0) return { memberships, current: null, all: false, scope: [] as typeof memberships };
  const preferred = await workspaceCookie();
  const all = preferred === ALL_BRANDS && memberships.length > 0;
  const current = memberships.find((member) => member.workspaceId === preferred) ?? memberships[0];
  // `scope` is what list pages show: every brand on the All tab, otherwise just the selected brand.
  const scope = all ? memberships : [current];
  return { memberships, current, all, scope };
}

export async function requireWorkspace(minimum: MemberRole = "VIEWER") {
  const user = await requireUser();
  const { memberships, current } = await resolveWorkspace(user.id);
  if (!current || !hasRole(current.role, minimum)) {
    return { user, memberships, current: null as typeof current };
  }
  return { user, memberships, current };
}

export function userIsAdmin(user: { email: string; platformRole?: string | null }) {
  if (user.platformRole === "ADMIN") return true;
  return isAdminEmail(user.email);
}

export { SESSION_DAYS };
