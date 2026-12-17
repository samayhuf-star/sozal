"use server";

import { revalidatePath } from "next/cache";
import type { MemberRole } from "@prisma/client";

import { isEmailAllowed } from "@/lib/allowlist";
import { hasRole, hashValue, newToken, requireUser, resolveWorkspace } from "@/lib/auth";
import { APP_NAME } from "@/lib/brand";
import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { appUrl } from "@/lib/env";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INVITE_ROLES: MemberRole[] = ["ADMIN", "EDITOR", "VIEWER"];

export async function inviteMember(emailInput: string, role: MemberRole) {
  const user = await requireUser();
  const { current } = await resolveWorkspace(user.id);
  if (!current || !hasRole(current.role, "ADMIN")) return { ok: false as const, error: "Only an admin can invite people." };
  if (!INVITE_ROLES.includes(role)) return { ok: false as const, error: "Choose admin, editor, or viewer." };
  const email = emailInput.trim().toLowerCase();
  if (!EMAIL.test(email)) return { ok: false as const, error: "Enter a valid email." };
  if (!isEmailAllowed(email)) return { ok: false as const, error: "That email is not authorized for this workspace." };

  const already = await prisma.user.findUnique({
    where: { email },
    include: { memberships: { where: { workspaceId: current.workspaceId } } },
  });
  if (already && already.memberships.length > 0) return { ok: false as const, error: "That person is already on this brand." };

  const token = newToken();
  await prisma.workspaceInvite.create({
    data: {
      workspaceId: current.workspaceId,
      email,
      role,
      tokenHash: hashValue(token),
      invitedById: user.id,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
  });
  const link = `${appUrl()}/invite/${token}`;
  await sendEmail({
    to: email,
    subject: `Join ${current.workspace.name} on ${APP_NAME}`,
    text: `${user.name ?? user.email} invited you to ${current.workspace.name} as ${role.toLowerCase()}.\n${link}\nThis link expires in 7 days.`,
    html: `<p>${user.name ?? user.email} invited you to <strong>${current.workspace.name}</strong> as ${role.toLowerCase()}.</p><p><a href="${link}">Accept the invite</a></p><p>This link expires in 7 days.</p>`,
  });
  revalidatePath("/dashboard/team");
  return { ok: true as const };
}

export async function acceptInvite(token: string) {
  const user = await requireUser();
  const invite = await prisma.workspaceInvite.findUnique({ where: { tokenHash: hashValue(token) } });
  if (!invite || invite.acceptedAt || invite.expiresAt < new Date()) {
    return { ok: false as const, error: "This invite has expired." };
  }
  if (!isEmailAllowed(invite.email) || !isEmailAllowed(user.email)) {
    return { ok: false as const, error: "That email is not authorized for this workspace." };
  }
  if (invite.email !== user.email) {
    return { ok: false as const, error: `Sign in as ${invite.email} to accept this invite.` };
  }
  await prisma.workspaceMember.upsert({
    where: { workspaceId_userId: { workspaceId: invite.workspaceId, userId: user.id } },
    create: { workspaceId: invite.workspaceId, userId: user.id, role: invite.role },
    update: { role: invite.role },
  });
  await prisma.workspaceInvite.update({ where: { id: invite.id }, data: { acceptedAt: new Date() } });
  const { setWorkspaceCookie } = await import("@/lib/auth");
  await setWorkspaceCookie(invite.workspaceId);
  revalidatePath("/dashboard");
  return { ok: true as const };
}

export async function removeMember(memberId: string) {
  const user = await requireUser();
  const { current } = await resolveWorkspace(user.id);
  if (!current || !hasRole(current.role, "ADMIN")) return { ok: false as const, error: "Only an admin can remove people." };
  const member = await prisma.workspaceMember.findFirst({ where: { id: memberId, workspaceId: current.workspaceId } });
  if (!member) return { ok: false as const, error: "Member not found." };
  if (member.role === "OWNER") return { ok: false as const, error: "The owner stays on the brand." };
  if (member.userId === user.id) return { ok: false as const, error: "Ask another admin to remove you." };
  await prisma.workspaceMember.delete({ where: { id: member.id } });
  revalidatePath("/dashboard/team");
  return { ok: true as const };
}
