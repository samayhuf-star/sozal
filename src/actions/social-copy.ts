"use server";

import { actionError, safeAction } from "@/lib/api-error";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { generateSocialCopy } from "@/lib/social-copy/generate";

/**
 * Suggest a relevant description and 7-8 distinct hashtags for the post being composed, from the current brand.
 * Always answers with copy: if the AI is slow or down, a deterministic brand-facts version comes back instead.
 */
export async function suggestPostCopy(input: { title?: string; caption?: string; mediaFilenames?: string[]; platforms?: string[]; timeoutMs?: number }) {
  return safeAction("suggestPostCopy", async () => {
    const user = await requireUser();
    const { current, all } = await resolveWorkspace(user.id);
    if (!current) return actionError("VALIDATION", "Create a brand first.");
    if (all) return actionError("VALIDATION", "Pick a brand tab first to create or change posts.");
    if (!hasRole(current.role, "EDITOR")) return actionError("FORBIDDEN", "You have view-only access to this brand.");
    const workspace = await prisma.workspace.findUnique({ where: { id: current.workspaceId } });
    if (!workspace) return actionError("NOT_FOUND", "That brand is no longer here.");
    const copy = await generateSocialCopy(
      {
        brand: { ...workspace, notes: "" },
        title: input.title?.slice(0, 200),
        caption: input.caption?.slice(0, 3000),
        mediaFilenames: (input.mediaFilenames ?? []).slice(0, 4).map((name) => name.slice(0, 120)),
        platforms: (input.platforms ?? []).slice(0, 12),
      },
      { timeoutMs: Math.min(Math.max(input.timeoutMs ?? 30_000, 2_000), 60_000) },
    );
    return { ok: true as const, description: copy.description, hashtags: copy.hashtags, source: copy.source };
  });
}
