import "server-only";

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";

import { NextResponse } from "next/server";

/** Serve a local file with HTTP Range support (video seeking). */
export async function serveFile(filePath: string, contentType: string, range: string | null) {
  const { size } = await stat(filePath);
  const headers = new Headers({ "content-type": contentType, "accept-ranges": "bytes", "cache-control": "private, max-age=300" });
  const match = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
  if (match && (match[1] || match[2])) {
    let start = match[1] ? Number(match[1]) : size - Number(match[2]);
    let end = match[1] && match[2] ? Number(match[2]) : size - 1;
    start = Math.max(0, start);
    end = Math.min(size - 1, end);
    if (start > end || start >= size) return new NextResponse(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    headers.set("content-range", `bytes ${start}-${end}/${size}`);
    headers.set("content-length", String(end - start + 1));
    return new NextResponse(Readable.toWeb(createReadStream(filePath, { start, end })) as ReadableStream, { status: 206, headers });
  }
  headers.set("content-length", String(size));
  return new NextResponse(Readable.toWeb(createReadStream(filePath)) as ReadableStream, { status: 200, headers });
}
