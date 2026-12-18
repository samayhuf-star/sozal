import { NextResponse } from "next/server";

import { getCurrentUser, resolveWorkspace } from "@/lib/auth";
import { enhancedClipPath } from "@/lib/clipper-enhance";
import { serveFile } from "@/lib/serve-file";
import { clipperBase, downloadClip, type EngineClip } from "@/lib/clipper";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Streams a finished clip from the engine to a signed-in member of the brand (supports seeking). */
export async function GET(request: Request, { params }: { params: Promise<{ jobId: string; index: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new NextResponse("Sign in required", { status: 401 });
  const { current } = await resolveWorkspace(user.id);
  if (!current) return new NextResponse("Not found", { status: 404 });
  const { jobId, index } = await params;
  const job = await prisma.clipJob.findFirst({ where: { id: jobId, workspaceId: current.workspaceId } });
  const clip = ((job?.result ?? []) as unknown as EngineClip[])[Number(index)];
  if (!clip?.videoPath.startsWith("/videos/")) return new NextResponse("Not found", { status: 404 });

  const range = request.headers.get("range");
  if (job && (job.fastMusic || job.hypergraphics)) {
    const file = await enhancedClipPath(
      { jobId: job.id, index: clip.index, title: clip.title, brand: current.workspace.name, fetchRaw: () => downloadClip(clip.videoPath) },
      job,
    );
    if (file) {
      const served = await serveFile(file, "video/mp4", range).catch(() => null);
      if (served) return served;
    }
  }
  // Enhancement off or failed: stream the engine's original clip.
  const upstream = await fetch(`${clipperBase()}${clip.videoPath}`, { headers: range ? { range } : {} }).catch(() => null);
  if (!upstream || !upstream.body) return new NextResponse("Clip engine unavailable", { status: 502 });
  const headers = new Headers();
  for (const name of ["content-type", "content-length", "content-range", "accept-ranges"]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  headers.set("cache-control", "private, max-age=300");
  return new NextResponse(upstream.body, { status: upstream.status, headers });
}
