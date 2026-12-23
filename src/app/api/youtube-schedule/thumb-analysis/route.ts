import { NextResponse } from "next/server";

import { apiError, withApi } from "@/lib/api-error";
import { getCurrentUser } from "@/lib/auth";
import { analyseThumbnail } from "@/lib/youtube/thumbnail-fetch";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Measures one thumbnail URL (size, brightness, contrast) so the Edit dialog can score a new image live. Sign-in required. */
export const GET = withApi(async (request: Request) => {
  const user = await getCurrentUser();
  if (!user) return apiError("UNAUTHENTICATED", "Sign in to check a thumbnail.");
  const url = new URL(request.url).searchParams.get("url") ?? "";
  if (url.length > 2000) return apiError("VALIDATION", "That URL is too long.");
  return NextResponse.json({ analysis: await analyseThumbnail(url) }, { headers: { "Cache-Control": "private, no-store" } });
});
