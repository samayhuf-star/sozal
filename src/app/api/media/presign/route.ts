import { NextResponse } from "next/server";

import { getCurrentUser, hasRole, isSameOriginRequest, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { createUploadTarget } from "@/lib/storage";
import { withApi } from "@/lib/api-error";

const IMAGE = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const VIDEO = new Set(["video/mp4", "video/quicktime", "video/webm"]);

export const POST = withApi(async (request: Request) => {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in to upload." }, { status: 401 });
  const { current, memberships } = await resolveWorkspace(user.id);
  if (!current) return NextResponse.json({ error: "Create a brand first." }, { status: 400 });

  const body = (await request.json()) as { filename?: string; contentType?: string; size?: number; workspaceId?: string };
  // Replacing media from the All tab uploads into the post's own brand.
  let workspaceId = current.workspaceId;
  if (body.workspaceId && body.workspaceId !== workspaceId) {
    const member = memberships.find((row) => row.workspaceId === body.workspaceId);
    if (!member || !hasRole(member.role, "EDITOR")) return NextResponse.json({ error: "You can't upload to that brand." }, { status: 403 });
    workspaceId = member.workspaceId;
  }
  const filename = (body.filename ?? "upload").slice(0, 180);
  const contentType = body.contentType ?? "";
  const size = Number(body.size ?? 0);
  const kind = IMAGE.has(contentType) ? "IMAGE" : VIDEO.has(contentType) ? "VIDEO" : null;
  if (!kind) return NextResponse.json({ error: "Use a JPEG, PNG, WebP, GIF, MP4, MOV, or WebM file." }, { status: 400 });
  if (size <= 0) return NextResponse.json({ error: "That file is empty." }, { status: 400 });
  if (kind === "IMAGE" && size > 8 * 1024 * 1024) return NextResponse.json({ error: "Images must be 8 MB or smaller." }, { status: 400 });
  if (kind === "VIDEO" && size > 100 * 1024 * 1024) return NextResponse.json({ error: "Videos must be 100 MB or smaller." }, { status: 400 });

  const asset = await prisma.mediaAsset.create({
    data: {
      workspaceId,
      uploadedById: user.id,
      kind,
      filename,
      contentType,
      sizeBytes: size,
      storageKey: "pending",
      status: "pending",
    },
  });
  const storageKey = `${workspaceId}/${asset.id}`;
  await prisma.mediaAsset.update({ where: { id: asset.id }, data: { storageKey } });
  const target = await createUploadTarget({ assetId: asset.id, contentType, storageKey });
  if (target.publicUrl) {
    await prisma.mediaAsset.update({ where: { id: asset.id }, data: { publicUrl: target.publicUrl } });
  }

  return NextResponse.json({ assetId: asset.id, uploadUrl: target.uploadUrl, method: target.method });
});
