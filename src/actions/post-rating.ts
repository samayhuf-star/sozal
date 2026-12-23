"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { actionError, safeAction } from "@/lib/api-error";
import { requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";

const input = z.object({ postId: z.string().min(1).max(64), rating: z.number().int().min(1).max(10).nullable() });

/** Set the owner's 1-10 score for a post, or clear it with null. Any member of the post's brand may do it. */
export async function setPostRating(postId: string, rating: number | null) {
  return safeAction("setPostRating", async () => {
    const parsed = input.safeParse({ postId, rating });
    if (!parsed.success) return actionError("VALIDATION", "A score is a whole number from 1 to 10.");
    const user = await requireUser();
    const { memberships } = await resolveWorkspace(user.id);
    const post = await prisma.post.findFirst({
      where: { id: parsed.data.postId, workspaceId: { in: memberships.map((member) => member.workspaceId) } },
      select: { id: true },
    });
    if (!post) return actionError("NOT_FOUND", "That post is no longer here.");
    await prisma.post.update({
      where: { id: post.id },
      data: { ownerRating: parsed.data.rating, ownerRatedAt: parsed.data.rating == null ? null : new Date() },
    });
    for (const path of ["/dashboard", "/dashboard/history", "/dashboard/autopilot", `/dashboard/posts/${post.id}`]) revalidatePath(path);
    return { ok: true as const, rating: parsed.data.rating };
  });
}
