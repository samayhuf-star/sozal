import { NextResponse } from "next/server";

import { getCurrentUser, getMemberships } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { thumbnailFor } from "@/lib/youtube/media-probe";

export const dynamic = "force-dynamic";

/**
 * Preview frame (JPEG) of a video attached to a scheduled/draft YouTube post in one of the signed-in user's brands.
 * Generated from the stored file with ffmpeg and cached in /tmp; 404 when it cannot be made (UI shows a placeholder).
 */
export async function GET(_request: Request, { params }: { params: Promise<{ mediaId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new NextResponse("Sign in required", { status: 401 });
  const { mediaId } = await params;
  if (!/^[\w-]{1,64}$/.test(mediaId)) return new NextResponse("Not found", { status: 404 });
  const memberships = await getMemberships(user.id);
  const workspaceIds = memberships.map((m) => m.workspaceId);
  if (workspaceIds.length === 0) return new NextResponse("Not found", { status: 404 });
  const asset = await prisma.mediaAsset.findFirst({
    where: {
      id: mediaId,
      workspaceId: { in: workspaceIds },
      status: "ready",
      posts: { some: { post: { dismissedAt: null, status: { in: ["DRAFT", "SCHEDULED"] }, targets: { some: { socialAccount: { platform: "YOUTUBE" } } } } } },
    },
    select: { id: true, kind: true, contentType: true, storageKey: true, sizeBytes: true },
  });
  if (!asset || !(asset.kind === "VIDEO" || asset.contentType.startsWith("video/"))) return new NextResponse("Not found", { status: 404 });
  const image = await thumbnailFor(asset.id, asset.storageKey, asset.sizeBytes).catch(() => null);
  if (!image) return new NextResponse("Thumbnail unavailable", { status: 404 });
  return new NextResponse(new Uint8Array(image), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" } });
}
