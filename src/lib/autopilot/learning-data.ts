import "server-only";

import { prisma } from "@/lib/db";
import { buildTasteProfile, formatLabel, tasteBlock, type LearningPost } from "@/lib/autopilot/learning";

/** Rated and published posts of one brand, in the shape learning.ts wants. Recent 300 only, to keep it cheap. */
export async function loadTasteProfile(workspaceId: string) {
  const rows = await prisma.post.findMany({
    where: { workspaceId, OR: [{ ownerRating: { not: null } }, { status: { in: ["PUBLISHED", "PARTIAL"] } }] },
    orderBy: { createdAt: "desc" },
    take: 300,
    select: {
      id: true,
      title: true,
      caption: true,
      ownerRating: true,
      media: { select: { mediaAsset: { select: { kind: true, contentType: true } } } },
      targets: { where: { status: "PUBLISHED" }, select: { socialAccountId: true, views: true, likes: true, comments: true, shares: true, metricsSyncedAt: true } },
    },
  });
  const posts: LearningPost[] = rows.map((row) => ({
    id: row.id,
    title: row.title,
    caption: row.caption,
    kind: formatLabel(row.media.map((item) => item.mediaAsset)),
    ownerRating: row.ownerRating,
    targets: row.targets.map((target) => ({ socialAccountId: target.socialAccountId, views: target.views, likes: target.likes, comments: target.comments, shares: target.shares, synced: target.metricsSyncedAt != null })),
  }));
  return buildTasteProfile(posts);
}

/** The prompt text for the writer, or "" when there is nothing to learn from. Never blocks planning. */
export async function loadTasteBlock(workspaceId: string) {
  try {
    return tasteBlock(await loadTasteProfile(workspaceId));
  } catch (error) {
    console.error("[sozal] taste profile failed", error instanceof Error ? error.message : error);
    return "";
  }
}
