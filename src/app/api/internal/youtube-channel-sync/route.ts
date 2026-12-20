import { NextResponse } from "next/server";

import { withApi } from "@/lib/api-error";
import { tokenOk } from "@/lib/provision";
import { syncAllChannels } from "@/lib/youtube/channels";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Stop starting new channels after this long so the host cron's 280 s request limit is never hit. */
const BUDGET_MS = 255_000;

/**
 * Server-side cron target (host cron, daily 07:00 UTC = 1:00 PM BDT): re-runs the exact My Channels
 * "Sync now" sync (getChannelData with refresh) for EVERY active channel: each Google-connected YouTube
 * account of every brand (several per brand are supported) and each quick-added public channel.
 * Plain YouTube/Post for Me reads only: never calls AI Insights, so it uses zero AI credits.
 * Guarded by the same internal bearer token as the other /api/internal routes.
 */
async function handle(request: Request) {
  if (!(await tokenOk(request.headers.get("authorization")))) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const results = await syncAllChannels(Date.now() + BUDGET_MS);
  const failures = results.filter((result) => result.error || result.skipped).length;
  console.info("[sozal] youtube channel cron sync", { channels: results.length, failures });
  return NextResponse.json(
    { ok: failures === 0, ai: false, channels: results.length, workspaces: new Set(results.map((result) => result.workspaceId)).size, results },
    { status: failures === 0 ? 200 : 500 },
  );
}

export const GET = withApi(handle);
export const POST = withApi(handle);
