import { NextResponse } from "next/server";

import { apiError, withApi } from "@/lib/api-error";
import { getCurrentUser } from "@/lib/auth";
import { getMergedMarketingSchedule as getContentMarketingSchedule } from "@/lib/content-marketing/local";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * The next 30 days of the Content Marketing schedule, read server-side from the read-only feed at
 * home.esamay.live/content-marketing/data.json. ?refresh=1 bypasses the 5 minute cache.
 */
export const GET = withApi(async (request: Request) => {
  const user = await getCurrentUser();
  if (!user) return apiError("UNAUTHENTICATED", "Sign in to see the Content Marketing schedule.");
  const refresh = new URL(request.url).searchParams.get("refresh") === "1";
  const result = await getContentMarketingSchedule({ refresh });
  return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
});
