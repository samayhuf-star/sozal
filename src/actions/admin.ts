"use server";

import { revalidatePath } from "next/cache";

import { audit } from "@/lib/audit";
import { requireUser, userIsAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";

async function requireAdmin() {
  const user = await requireUser();
  if (!userIsAdmin(user)) throw new Error("Not an admin.");
  return user;
}

export async function setUserSuspended(userId: string, suspended: boolean) {
  const admin = await requireAdmin();
  if (admin.id === userId && suspended) return { ok: false as const, error: "You cannot suspend your own admin account." };
  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) return { ok: false as const, error: "User not found." };
  await prisma.user.update({
    where: { id: userId },
    data: { suspendedAt: suspended ? new Date() : null },
  });
  if (suspended) await prisma.session.deleteMany({ where: { userId } });
  await audit({
    actorId: admin.id,
    action: suspended ? "user.suspend" : "user.unsuspend",
    entityType: "user",
    entityId: userId,
    metadata: { email: target.email },
  });
  revalidatePath("/admin/users");
  revalidatePath("/admin");
  return { ok: true as const };
}
