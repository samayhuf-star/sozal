"use server";

import { revalidatePath } from "next/cache";

import { requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { refreshMetrics, syncPublishingPosts } from "@/lib/publishing";

/** Ask Post for Me how in-flight posts went, then pull fresh stats for recent published ones. */
export async function syncHistory() {
  const user = await requireUser();
  const { memberships } = await resolveWorkspace(user.id);
  const workspaceIds = memberships.map((member) => member.workspaceId);
  await syncPublishingPosts();
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const updated = await refreshMetrics({ post: { workspaceId: { in: workspaceIds }, publishedAt: { gte: since } } });
  revalidatePath("/dashboard/history");
  revalidatePath("/dashboard/analytics");
  return { ok: true as const, updated };
}

export async function syncOnePost(postId: string) {
  const user = await requireUser();
  const { memberships } = await resolveWorkspace(user.id);
  const post = await prisma.post.findFirst({
    where: { id: postId, workspaceId: { in: memberships.map((member) => member.workspaceId) } },
    select: { id: true },
  });
  if (!post) return { ok: false as const };
  await syncPublishingPosts();
  await refreshMetrics({ postId: post.id });
  revalidatePath("/dashboard/history");
  return { ok: true as const };
}
