import { NextResponse } from "next/server";

import { getCurrentUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { entitlementsFor } from "@/lib/entitlements";
import { createUploadTarget } from "@/lib/storage";

const IMAGE = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const VIDEO = new Set(["video/mp4", "video/quicktime", "video/webm"]);

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in to upload." }, { status: 401 });
  const { current } = await resolveWorkspace(user.id);
  if (!current) return NextResponse.json({ error: "Create a brand first." }, { status: 400 });

  const body = (await request.json()) as { filename?: string; contentType?: string; size?: number };
  const filename = (body.filename ?? "upload").slice(0, 180);
  const contentType = body.contentType ?? "";
  const size = Number(body.size ?? 0);
  const kind = IMAGE.has(contentType) ? "IMAGE" : VIDEO.has(contentType) ? "VIDEO" : null;
  if (!kind) return NextResponse.json({ error: "Use a JPEG, PNG, WebP, GIF, MP4, MOV, or WebM file." }, { status: 400 });
  if (size <= 0) return NextResponse.json({ error: "That file is empty." }, { status: 400 });
  if (kind === "IMAGE" && size > 8 * 1024 * 1024) return NextResponse.json({ error: "Images must be 8 MB or smaller." }, { status: 400 });
  if (kind === "VIDEO" && size > 100 * 1024 * 1024) return NextResponse.json({ error: "Videos must be 100 MB or smaller." }, { status: 400 });

  if (kind === "VIDEO") {
    const entitlements = entitlementsFor(
      current.workspace.billingAccount,
      current.workspace.billingAccount.owner?.email,
    );
    if (!entitlements.unlimited && Number.isFinite(entitlements.videoStorageBytes)) {
      const nextBytes = current.workspace.videoBytes + BigInt(size);
      if (nextBytes > BigInt(entitlements.videoStorageBytes)) {
        return NextResponse.json({ error: "This brand is at its video storage cap." }, { status: 400 });
      }
    }
  }

  const asset = await prisma.mediaAsset.create({
    data: {
      workspaceId: current.workspaceId,
      uploadedById: user.id,
      kind,
      filename,
      contentType,
      sizeBytes: size,
      storageKey: "pending",
      status: "pending",
    },
  });
  const storageKey = `${current.workspaceId}/${asset.id}`;
  await prisma.mediaAsset.update({ where: { id: asset.id }, data: { storageKey } });
  const target = await createUploadTarget({ assetId: asset.id, contentType, storageKey });
  if (target.publicUrl) {
    await prisma.mediaAsset.update({ where: { id: asset.id }, data: { publicUrl: target.publicUrl } });
  }

  return NextResponse.json({ assetId: asset.id, uploadUrl: target.uploadUrl, method: target.method });
}
