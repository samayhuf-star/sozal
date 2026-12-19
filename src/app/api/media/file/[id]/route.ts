import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";

import { NextResponse } from "next/server";

import { prisma } from "@/lib/db";
import { localPath, r2Configured } from "@/lib/storage";
import { withApi } from "@/lib/api-error";
import { parseByteRange } from "@/lib/media-range";

type Context = { params: Promise<{ id: string }> };

/**
 * Public media files (used by social platforms and the dashboard preview).
 * Supports HTTP Range (206) and HEAD so iOS Safari can play MP4 videos.
 */
async function serve(request: Request, context: Context, headOnly: boolean) {
  const { id } = await context.params;
  const asset = await prisma.mediaAsset.findUnique({ where: { id } });
  if (!asset || asset.status !== "ready") return new NextResponse("Not found", { status: 404 });
  if (r2Configured() && asset.publicUrl?.startsWith("http")) {
    return NextResponse.redirect(asset.publicUrl);
  }

  const filePath = localPath(asset.storageKey);
  let total: number;
  try {
    const info = await stat(filePath);
    if (!info.isFile()) return new NextResponse("Not found", { status: 404 });
    total = info.size;
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }

  const base: Record<string, string> = {
    "Content-Type": asset.contentType,
    "Cache-Control": "public, max-age=31536000, immutable",
    "Accept-Ranges": "bytes",
  };

  const range = parseByteRange(request.headers.get("range"), total);

  if (range.kind === "unsatisfiable") {
    return new NextResponse(null, {
      status: 416,
      headers: { ...base, "Content-Range": "bytes */" + total, "Content-Length": "0" },
    });
  }

  if (range.kind === "partial") {
    const { start, end } = range;
    const headers = {
      ...base,
      "Content-Range": "bytes " + start + "-" + end + "/" + total,
      "Content-Length": String(end - start + 1),
    };
    if (headOnly) return new NextResponse(null, { status: 206, headers });
    const body = Readable.toWeb(createReadStream(filePath, { start, end })) as ReadableStream;
    return new NextResponse(body, { status: 206, headers });
  }

  const headers = { ...base, "Content-Length": String(total) };
  if (headOnly || total === 0) return new NextResponse(null, { status: 200, headers });
  const body = Readable.toWeb(createReadStream(filePath)) as ReadableStream;
  return new NextResponse(body, { status: 200, headers });
}

export const GET = withApi((request: Request, context: Context) => serve(request, context, false));
export const HEAD = withApi((request: Request, context: Context) => serve(request, context, true));
