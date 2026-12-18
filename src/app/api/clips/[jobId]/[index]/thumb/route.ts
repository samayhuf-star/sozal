import { NextResponse } from "next/server";

import { getCurrentUser, resolveWorkspace } from "@/lib/auth";
import { downloadClip, type EngineClip } from "@/lib/clipper";
import { thumbnailPath } from "@/lib/clipper-enhance";
import { prisma } from "@/lib/db";
import { serveFile } from "@/lib/serve-file";

export const dynamic = "force-dynamic";

/** Branded 1080x1920 PNG thumbnail for a finished Short, for signed-in members of the brand. */
export async function GET(_request: Request, { params }: { params: Promise<{ jobId: string; index: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new NextResponse("Sign in required", { status: 401 });
  const { current } = await resolveWorkspace(user.id);
  if (!current) return new NextResponse("Not found", { status: 404 });
  const { jobId, index } = await params;
  const job = await prisma.clipJob.findFirst({ where: { id: jobId, workspaceId: current.workspaceId } });
  const clip = ((job?.result ?? []) as unknown as EngineClip[])[Number(index)];
  if (!job || !job.autoThumbnail || !clip?.videoPath.startsWith("/videos/")) return new NextResponse("Not found", { status: 404 });

  const file = await thumbnailPath({
    jobId: job.id,
    index: clip.index,
    title: clip.title,
    brand: current.workspace.name,
    fetchRaw: () => downloadClip(clip.videoPath),
  });
  const served = file ? await serveFile(file, "image/png", null).catch(() => null) : null;
  return served ?? new NextResponse("Thumbnail unavailable", { status: 404 });
}
