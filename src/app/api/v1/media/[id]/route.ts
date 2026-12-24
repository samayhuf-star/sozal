import { unlink } from "fs/promises";

import { corsPreflight, jsonError, jsonOk, requireApiAuth, workspaceScope } from "@/lib/api-auth";
import { withApi } from "@/lib/api-error";
import { principalHasBrandRole } from "@/lib/api-permissions";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { localPath, r2Configured } from "@/lib/storage";

export const dynamic = "force-dynamic";

/**
 * Delete a media file: its stored file and its database record.
 * 404 when it does not exist (or is outside the token's brands), 409 when a post still uses it.
 */
export const DELETE = withApi(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  const asset = await prisma.mediaAsset.findUnique({
    where: { id },
    include: { posts: { select: { postId: true, post: { select: { status: true } } } } },
  });
  if (!asset) return jsonError("Media not found.", 404);
  const scope = workspaceScope(auth.principal, asset.workspaceId);
  if (scope === "__denied__" || scope === "__none__") return jsonError("Media not found.", 404);
  if (!(await principalHasBrandRole(auth.principal, asset.workspaceId, "EDITOR"))) return jsonError("Editor access to this brand is required.", 403);
  if (asset.posts.length > 0) {
    return jsonError("This file is used by " + asset.posts.length + " post(s). Remove it from those posts first.", 409);
  }

  if (asset.storageKey && asset.storageKey !== "pending") {
    if (r2Configured()) {
      // Files uploaded while R2 is configured live in the bucket; delete through the same client settings as uploads.
      const { deleteRemoteObject } = await import("@/lib/storage-delete");
      await deleteRemoteObject(asset.storageKey).catch(() => undefined);
    } else {
      await unlink(localPath(asset.storageKey)).catch(() => undefined);
    }
  }
  await prisma.mediaAsset.delete({ where: { id: asset.id } });
  if (asset.kind === "VIDEO") {
    await prisma.workspace.update({ where: { id: asset.workspaceId }, data: { videoBytes: { decrement: BigInt(asset.sizeBytes) } } }).catch(() => undefined);
    await prisma.$executeRaw`UPDATE "Workspace" SET "videoBytes" = 0 WHERE "id" = ${asset.workspaceId} AND "videoBytes" < 0`.catch(() => undefined);
  }
  await audit({ actorId: auth.principal.source === "token" ? auth.principal.userId ?? null : null, action: "media.delete", entityType: "media", entityId: asset.id, metadata: { workspaceId: asset.workspaceId, via: "api" } }).catch(() => undefined);
  return jsonOk({ deleted: true, id: asset.id });
});

export const OPTIONS = corsPreflight;
