import "server-only";

import { revalidatePath } from "next/cache";

import { hasRole } from "@/lib/auth";
import { parseBrandUpdate, type BrandUpdateInput } from "@/lib/brand-edit";
import { prisma } from "@/lib/db";
import { fetchLogoAsDataUrl } from "@/lib/remote-logo";

export type BrandRecord = { id: string; name: string; description: string | null; timezone: string; logoUrl: string | null };
export type BrandUpdateOutcome = { ok: true; brand: BrandRecord } | { ok: false; status: number; error: string };

const SELECT = { id: true, name: true, description: true, timezone: true, logoUrl: true } as const;

/** Updates a brand the user administers. Used by PATCH /api/brands/[id]. */
export async function updateBrandForUser(userId: string, workspaceId: string, input: BrandUpdateInput): Promise<BrandUpdateOutcome> {
  const member = await prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId } }, select: { role: true } });
  if (!member) return { ok: false, status: 404, error: "Brand not found." };
  if (!hasRole(member.role, "ADMIN")) return { ok: false, status: 403, error: "Only a brand admin or owner can change brand settings." };

  const parsed = parseBrandUpdate(input);
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error };
  const data = { ...parsed.data };
  if (parsed.remoteLogoUrl) {
    const logo = await fetchLogoAsDataUrl(parsed.remoteLogoUrl);
    if (!logo.ok) return { ok: false, status: 400, error: logo.error };
    data.logoUrl = logo.logoUrl;
  }
  const brand = await prisma.workspace.update({ where: { id: workspaceId }, data, select: SELECT });
  revalidatePath("/dashboard", "layout");
  revalidatePath("/dashboard/brands");
  revalidatePath("/dashboard/settings");
  return { ok: true, brand };
}

export async function readBrandForUser(userId: string, workspaceId: string) {
  const member = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { role: true, workspace: { select: SELECT } },
  });
  if (!member) return null;
  const accounts = await prisma.socialAccount.findMany({
    where: { workspaceId },
    orderBy: [{ connectedAt: "asc" }, { username: "asc" }],
    select: { id: true, platform: true, username: true, displayName: true, avatarUrl: true, health: true, healthDetail: true },
  });
  return { brand: member.workspace, role: member.role, accounts };
}
