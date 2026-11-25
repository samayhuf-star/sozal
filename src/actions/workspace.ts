"use server";

import { randomBytes } from "crypto";
import { revalidatePath } from "next/cache";

import { hasRole, requireUser, setWorkspaceCookie } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { entitlementsFor } from "@/lib/entitlements";
import { TRIAL_DAYS } from "@/lib/pricing";
import { TIMEZONES } from "@/lib/time";

function slugify(name: string) {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  return `${base || "brand"}-${randomBytes(3).toString("hex")}`;
}

export async function createWorkspace(nameInput: string, timezoneInput: string) {
  const user = await requireUser();
  const name = nameInput.trim();
  const timezone = TIMEZONES.includes(timezoneInput as (typeof TIMEZONES)[number]) ? timezoneInput : "Asia/Kolkata";
  if (name.length < 2 || name.length > 80) return { ok: false as const, error: "Use a brand name between 2 and 80 characters." };

  let billing = await prisma.billingAccount.findUnique({ where: { ownerUserId: user.id } });
  if (!billing) {
    billing = await prisma.billingAccount.create({
      data: {
        ownerUserId: user.id,
        plan: "TRIAL",
        status: "TRIALING",
        trialEndsAt: new Date(Date.now() + TRIAL_DAYS * 24 * 60 * 60 * 1000),
      },
    });
  }

  const entitlements = entitlementsFor(billing);
  const count = await prisma.workspace.count({ where: { billingAccountId: billing.id } });
  if (count >= entitlements.workspaces) {
    return {
      ok: false as const,
      error: entitlements.trial
        ? "The trial includes one brand. Upgrade to Agency to add more."
        : `Your ${entitlements.planName} plan includes ${entitlements.workspaces} brand${entitlements.workspaces === 1 ? "" : "s"}.`,
    };
  }

  const workspace = await prisma.workspace.create({
    data: {
      name,
      slug: slugify(name),
      timezone,
      billingAccountId: billing.id,
      postformeExternalId: `pending-${randomBytes(8).toString("hex")}`,
      members: { create: { userId: user.id, role: "OWNER" } },
    },
  });
  await prisma.workspace.update({
    where: { id: workspace.id },
    data: { postformeExternalId: workspace.id },
  });
  await setWorkspaceCookie(workspace.id);
  revalidatePath("/dashboard");
  return { ok: true as const, workspaceId: workspace.id };
}

export async function switchWorkspace(workspaceId: string) {
  const user = await requireUser();
  const member = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: user.id } },
  });
  if (!member) return { ok: false as const, error: "You are not a member of that brand." };
  await setWorkspaceCookie(workspaceId);
  revalidatePath("/dashboard");
  return { ok: true as const };
}

export async function updateWorkspace(nameInput: string, timezoneInput: string) {
  const user = await requireUser();
  const { resolveWorkspace } = await import("@/lib/auth");
  const { current } = await resolveWorkspace(user.id);
  if (!current || !hasRole(current.role, "ADMIN")) return { ok: false as const, error: "Only an admin can change brand settings." };
  const name = nameInput.trim();
  if (name.length < 2) return { ok: false as const, error: "Enter a brand name." };
  const timezone = TIMEZONES.includes(timezoneInput as (typeof TIMEZONES)[number]) ? timezoneInput : current.workspace.timezone;
  await prisma.workspace.update({ where: { id: current.workspaceId }, data: { name, timezone } });
  revalidatePath("/dashboard/settings");
  return { ok: true as const };
}

export async function updateProfile(nameInput: string) {
  const user = await requireUser();
  const name = nameInput.trim();
  if (name.length > 80) return { ok: false as const, error: "Name is too long." };
  await prisma.user.update({ where: { id: user.id }, data: { name: name || null } });
  revalidatePath("/dashboard/settings");
  return { ok: true as const };
}
