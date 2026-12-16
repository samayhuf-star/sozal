import "server-only";

import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";

const LOCKED = new Set(["PUBLISHED", "PUBLISHING", "PARTIAL"]);

type Fail = { ok: false; error: string; status: number };
const fail = (error: string, status = 400): Fail => ({ ok: false, error, status });

/**
 * Replace the pictures or video on a post that has not been sent yet, keeping its caption,
 * accounts and schedule. `allowedWorkspaceIds` limits which brands the caller may touch
 * (omit for admin/API callers that already checked scope).
 */
export async function swapPostMedia(input: { postId: string; mediaIds: string[]; allowedWorkspaceIds?: string[]; actorId?: string | null }) {
  const post = await prisma.post.findUnique({ where: { id: input.postId } });
  if (!post) return fail("Post not found.", 404);
  if (input.allowedWorkspaceIds && !input.allowedWorkspaceIds.includes(post.workspaceId)) return fail("Post not found.", 404);
  if (LOCKED.has(post.status) || post.postformePostId) return fail("This post was already sent to the networks, so its media can't be replaced.");

  const ids = [...new Set(input.mediaIds)];
  const media = ids.length
    ? await prisma.mediaAsset.findMany({ where: { id: { in: ids }, workspaceId: post.workspaceId, status: "ready" } })
    : [];
  if (media.length !== ids.length) return fail("One of the files is missing or still uploading.");
  const videos = media.filter((item) => item.kind === "VIDEO");
  const images = media.filter((item) => item.kind === "IMAGE");
  if (videos.length > 1) return fail("A post can include one video.");
  if (videos.length && images.length) return fail("Use images or a video, not both.");

  await prisma.$transaction([
    prisma.postMedia.deleteMany({ where: { postId: post.id } }),
    ...(ids.length ? [prisma.postMedia.createMany({ data: ids.map((mediaAssetId, sortOrder) => ({ postId: post.id, mediaAssetId, sortOrder })) })] : []),
  ]);
  await audit({ actorId: input.actorId ?? null, action: "post.media.replace", entityType: "post", entityId: post.id, metadata: { mediaIds: ids } });
  return { ok: true as const, postId: post.id, workspaceId: post.workspaceId };
}
