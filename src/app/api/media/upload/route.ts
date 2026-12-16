import { NextResponse } from "next/server";

import { prisma } from "@/lib/db";
import { verifyUploadToken, writeLocalObject } from "@/lib/storage";
import { withApi } from "@/lib/api-error";

export const PUT = withApi(async (request: Request) => {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const verified = verifyUploadToken(token);
  if (!verified) return NextResponse.json({ error: "Upload link expired." }, { status: 401 });

  const asset = await prisma.mediaAsset.findUnique({ where: { id: verified.assetId } });
  if (!asset || asset.status === "ready") return NextResponse.json({ error: "Upload is not pending." }, { status: 400 });

  const body = Buffer.from(await request.arrayBuffer());
  if (body.byteLength === 0 || body.byteLength > asset.sizeBytes + 1024) {
    return NextResponse.json({ error: "Unexpected file size." }, { status: 400 });
  }
  await writeLocalObject(asset.storageKey, body);
  return NextResponse.json({ ok: true });
});
