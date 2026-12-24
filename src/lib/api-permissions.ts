import "server-only";

import type { MemberRole } from "@prisma/client";

import type { ApiPrincipal } from "@/lib/api-auth";
import { hasRole, userIsAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";

/**
 * Platform admin check for API principals: superadmin keys, or a personal token whose owner is a Sozal admin.
 * Brand-scoped admin API keys are not platform admins.
 */
export async function principalIsAdmin(principal: ApiPrincipal): Promise<boolean> {
  if (principal.superadmin) return true;
  if (principal.source !== "token" || !principal.userId) return false;
  const user = await prisma.user.findUnique({ where: { id: principal.userId }, select: { email: true, platformRole: true } });
  return Boolean(user && userIsAdmin(user));
}

/** The user id behind a principal, for audit fields. */
export function principalActorId(principal: ApiPrincipal) {
  return principal.source === "token" ? principal.userId ?? null : null;
}

/** Personal tokens act with their owner's brand role; admin keys keep their existing brand access. */
export async function principalHasBrandRole(principal: ApiPrincipal, workspaceId: string, minimum: MemberRole): Promise<boolean> {
  if (principal.source !== "token") return true;
  if (!principal.userId) return false;
  const member = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: principal.userId } },
    select: { role: true },
  });
  return Boolean(member && hasRole(member.role, minimum));
}
