"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { actionError, safeAction } from "@/lib/api-error";
import { audit } from "@/lib/audit";
import { hasRole, requireUser } from "@/lib/auth";
import { BRAND_TYPES } from "@/lib/autopilot/brand-plan";
import { prisma } from "@/lib/db";
import { cleanTags } from "@/lib/hashtags";

const url = z
  .string()
  .trim()
  .max(500)
  .transform((value) => (value === "" ? null : value))
  .refine((value) => value === null || /^https?:\/\/[^\s]+$/i.test(value), "Use a full web address starting with https://");

const schema = z.object({
  brandType: z.enum(["", ...BRAND_TYPES]).transform((value) => (value === "" ? null : value)),
  primaryUrl: url,
  appStoreUrl: url,
  playStoreUrl: url,
  youtubeChannelUrl: url,
  mainVideoUrl: url,
  courseUrl: url,
  bookingUrl: url,
  brandHashtags: z.string().max(400),
  tagline: z.string().trim().max(120).transform((value) => value || null),
  valueProps: z.string().trim().max(1500).transform((value) => value || null),
});

/** Save the optional brand profile Content Autopilot uses. Brand admins and owners only. */
export async function updateBrandProfile(workspaceId: string, input: unknown) {
  return safeAction("updateBrandProfile", async () => {
    const user = await requireUser();
    const member = await prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId: user.id } } });
    if (!member || !hasRole(member.role, "ADMIN")) return actionError("FORBIDDEN", "Only a brand admin or owner can change the brand profile.");
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return actionError("VALIDATION", `${first.path.join(".") || "input"}: ${first.message}`);
    }
    const { brandHashtags, ...rest } = parsed.data;
    const tags = cleanTags(brandHashtags.split(/[\s,]+/)).slice(0, 10);
    await prisma.workspace.update({ where: { id: workspaceId }, data: { ...rest, brandHashtags: tags } });
    await audit({ actorId: user.id, action: "brand.profile.update", entityType: "workspace", entityId: workspaceId, metadata: { fields: Object.keys(rest) } });
    revalidatePath("/dashboard/settings");
    return { ok: true as const };
  });
}
