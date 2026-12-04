"use server";

import { randomBytes } from "crypto";
import { revalidatePath } from "next/cache";

import { ALL_BRANDS, hasRole, requireUser, setWorkspaceCookie } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { brandLimitMessage, entitlementsFor } from "@/lib/entitlements";
import { getTrialDays } from "@/lib/settings";
import { TIMEZONES } from "@/lib/time";

function slugify(name: string) {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  return `${base || "brand"}-${randomBytes(3).toString("hex")}`;
}

const LOGO_MAX_CHARS = 420_000;
const LOGO_PREFIX = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i;

function parseLogo(logoInput: string | null | undefined): { ok: true; logoUrl?: string | null } | { ok: false; error: string } {
  if (logoInput === undefined) return { ok: true };
  if (logoInput === null || logoInput === "") return { ok: true, logoUrl: null };
  const value = logoInput.trim();
  if (!LOGO_PREFIX.test(value)) return { ok: false, error: "Use a PNG, JPG, WEBP, or GIF logo." };
  if (value.length > LOGO_MAX_CHARS) return { ok: false, error: "Logo must be under 300 KB." };
  return { ok: true, logoUrl: value };
}

async function billingForUser(userId: string) {
  let billing = await prisma.billingAccount.findUnique({ where: { ownerUserId: userId } });
  if (!billing) {
    billing = await prisma.billingAccount.create({
      data: {
        ownerUserId: userId,
        plan: "TRIAL",
        status: "TRIALING",
        trialEndsAt: new Date(Date.now() + (await getTrialDays()) * 24 * 60 * 60 * 1000),
      },
    });
  }
  return billing;
}

export async function createWorkspace(nameInput: string, timezoneInput: string, logoInput?: string | null) {
  const user = await requireUser();
  const name = nameInput.trim();
  const timezone = TIMEZONES.includes(timezoneInput as (typeof TIMEZONES)[number]) ? timezoneInput : "Asia/Kolkata";
  if (name.length < 2 || name.length > 80) return { ok: false as const, error: "Use a brand name between 2 and 80 characters." };
  const logo = parseLogo(logoInput);
  if (!logo.ok) return { ok: false as const, error: logo.error };

  const billing = await billingForUser(user.id);
  const entitlements = entitlementsFor(billing, user.email);
  const count = await prisma.workspace.count({ where: { billingAccountId: billing.id } });
  if (count >= entitlements.workspaces) {
    return {
      ok: false as const,
      upgrade: true as const,
      error: brandLimitMessage(entitlements),
    };
  }

  const workspace = await prisma.workspace.create({
    data: {
      name,
      slug: slugify(name),
      timezone,
      logoUrl: logo.logoUrl ?? undefined,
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
  if (workspaceId === ALL_BRANDS) {
    await setWorkspaceCookie(ALL_BRANDS);
    revalidatePath("/dashboard");
    return { ok: true as const };
  }
  const member = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: user.id } },
  });
  if (!member) return { ok: false as const, error: "You are not a member of that brand." };
  await setWorkspaceCookie(workspaceId);
  revalidatePath("/dashboard");
  return { ok: true as const };
}

export async function updateWorkspace(nameInput: string, timezoneInput: string, logoInput?: string | null) {
  const user = await requireUser();
  const { resolveWorkspace } = await import("@/lib/auth");
  const { current } = await resolveWorkspace(user.id);
  if (!current) return { ok: false as const, error: "Choose a brand first." };
  return updateBrand(current.workspaceId, nameInput, timezoneInput, logoInput);
}

export async function updateBrand(workspaceId: string, nameInput: string, timezoneInput: string, logoInput?: string | null) {
  const user = await requireUser();
  const member = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: user.id } },
    include: { workspace: true },
  });
  if (!member || !hasRole(member.role, "ADMIN")) {
    return { ok: false as const, error: "Only a brand admin or owner can change brand settings." };
  }
  const name = nameInput.trim();
  if (name.length < 2) return { ok: false as const, error: "Enter a brand name." };
  if (name.length > 80) return { ok: false as const, error: "Use a brand name between 2 and 80 characters." };
  const timezone = TIMEZONES.includes(timezoneInput as (typeof TIMEZONES)[number]) ? timezoneInput : member.workspace.timezone;
  const logo = parseLogo(logoInput);
  if (!logo.ok) return { ok: false as const, error: logo.error };
  await prisma.workspace.update({
    where: { id: workspaceId },
    data: {
      name,
      timezone,
      ...(logo.logoUrl !== undefined ? { logoUrl: logo.logoUrl } : {}),
    },
  });
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/settings");
  revalidatePath("/dashboard/brands");
  return { ok: true as const };
}

export async function deleteBrand(workspaceId: string, confirmName: string) {
  const user = await requireUser();
  const member = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: user.id } },
    include: { workspace: true },
  });
  if (!member || member.role !== "OWNER") {
    return { ok: false as const, error: "Only the brand owner can delete it." };
  }
  if (confirmName.trim() !== member.workspace.name) {
    return { ok: false as const, error: "Type the brand name exactly to confirm deletion." };
  }

  const memberships = await prisma.workspaceMember.findMany({
    where: { userId: user.id, workspaceId: { not: workspaceId } },
    orderBy: { createdAt: "asc" },
  });

  await prisma.workspace.delete({ where: { id: workspaceId } });

  if (memberships[0]) {
    await setWorkspaceCookie(memberships[0].workspaceId);
  }
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/brands");
  return { ok: true as const, nextWorkspaceId: memberships[0]?.workspaceId ?? null };
}

export async function updateProfile(nameInput: string) {
  const user = await requireUser();
  const name = nameInput.trim();
  if (name.length > 80) return { ok: false as const, error: "Name is too long." };
  await prisma.user.update({ where: { id: user.id }, data: { name: name || null } });
  revalidatePath("/dashboard/settings");
  return { ok: true as const };
}
