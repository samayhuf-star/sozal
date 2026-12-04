import { NextResponse } from "next/server";

import { prisma } from "@/lib/db";
import { readLocalObject, r2Configured } from "@/lib/storage";
import { withApi } from "@/lib/api-error";

export const GET = withApi(async (_request: Request, context: { params: Promise<{ id: string }> }) => {
  const { id } = await context.params;
  const asset = await prisma.mediaAsset.findUnique({ where: { id } });
  if (!asset || asset.status !== "ready") return new NextResponse("Not found", { status: 404 });
  if (r2Configured() && asset.publicUrl?.startsWith("http")) {
    return NextResponse.redirect(asset.publicUrl);
  }
  try {
    const bytes = await readLocalObject(asset.storageKey);
    return new NextResponse(bytes, {
      headers: {
        "Content-Type": asset.contentType,
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
});
