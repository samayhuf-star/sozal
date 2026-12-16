import { NextResponse } from "next/server";

import { getCurrentUser, isSameOriginRequest, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { objectExists } from "@/lib/storage";
import { withApi } from "@/lib/api-error";

export const POST = withApi(async (request: Request) => {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in to upload." }, { status: 401 });
  const { current, memberships } = await resolveWorkspace(user.id);
  if (!current) return NextResponse.json({ error: "Create a brand first." }, { status: 400 });

  const body = (await request.json()) as { assetId?: string };
  const asset = await prisma.mediaAsset.findFirst({
    where: { id: body.assetId, workspaceId: { in: memberships.map((row) => row.workspaceId) } },
  });
  if (!asset) return NextResponse.json({ error: "File not found." }, { status: 404 });
  if (asset.status === "ready") {
    return NextResponse.json({ ok: true, url: asset.publicUrl ?? `/api/media/file/${asset.id}` });
  }

  const exists = await objectExists(asset.storageKey);
  if (!exists) return NextResponse.json({ error: "The file did not finish uploading." }, { status: 400 });

  const publicUrl = asset.publicUrl ?? `/api/media/file/${asset.id}`;
  const updated = await prisma.mediaAsset.updateMany({
    where: { id: asset.id, status: "pending" },
    data: { status: "ready", publicUrl },
  });
  if (updated.count === 1 && asset.kind === "VIDEO") {
    await prisma.workspace.update({
      where: { id: asset.workspaceId },
      data: { videoBytes: { increment: BigInt(asset.sizeBytes) } },
    });
  }

  return NextResponse.json({ ok: true, url: publicUrl });
});
