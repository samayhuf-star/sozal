import "server-only";

import { env } from "@/lib/env";
import { currentGeminiKey } from "@/lib/gemini-pool";

/**
 * Engine adapter for OpenShorts (MIT, https://github.com/mutonby/openshorts).
 * It transcribes the video, picks the strongest moments, reframes to 9:16 and
 * burns captions. Sozal only talks to its HTTP API.
 */
export function clipperBase() {
  return (env("CLIPPER_URL") ?? "http://127.0.0.1:8000").replace(/\/$/, "");
}

async function headers(extra?: Record<string, string>) {
  const h: Record<string, string> = { ...extra };
  // The clipper takes one key; send the key the Gemini pool would use next (first enabled, non-exhausted key).
  const gemini = await currentGeminiKey();
  if (gemini) h["X-Gemini-Key"] = gemini;
  return h;
}

export type EngineClip = {
  index: number;
  title: string;
  description: string;
  videoPath: string;
  startSeconds: number | null;
  endSeconds: number | null;
  score: number | null;
};

export type EngineStatus = {
  status: "queued" | "processing" | "completed" | "failed";
  logTail: string;
  clips: EngineClip[];
  error?: string;
};

export async function clipperHealthy() {
  try {
    const res = await fetch(`${clipperBase()}/health`, { signal: AbortSignal.timeout(4000) });
    return res.ok;
  } catch {
    return false;
  }
}

export async function startEngineJob(input: {
  url: string;
  targetClips: number;
  minSeconds: number;
  maxSeconds: number;
  captions: boolean;
}) {
  const res = await fetch(`${clipperBase()}/api/process`, {
    method: "POST",
    headers: await headers({ "content-type": "application/json" }),
    body: JSON.stringify({
      url: input.url,
      acknowledged: true,
      output_format: "vertical",
      target_clips: input.targetClips,
      clip_min_seconds: input.minSeconds,
      clip_max_seconds: input.maxSeconds,
      captions: input.captions ? "true" : "false",
    }),
    signal: AbortSignal.timeout(30000),
  }).catch(() => null);
  if (!res) return { ok: false as const, error: "The clip engine is not reachable. Start it on the server (see ops/clipper/README.md)." };
  const body = (await res.json().catch(() => ({}))) as { job_id?: string; detail?: unknown };
  if (!res.ok || !body.job_id) {
    return { ok: false as const, error: typeof body.detail === "string" ? body.detail : `Clip engine refused the video (${res.status}).` };
  }
  return { ok: true as const, jobId: body.job_id };
}

function num(value: unknown) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

export async function engineStatus(jobId: string): Promise<EngineStatus | null> {
  const res = await fetch(`${clipperBase()}/api/status/${encodeURIComponent(jobId)}`, {
    headers: await headers(),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!res || !res.ok) return null;
  const body = (await res.json()) as {
    status?: string;
    logs?: string[];
    result?: { clips?: Record<string, unknown>[] } | null;
  };
  const raw = body.status ?? "processing";
  const status = raw === "completed" ? "completed" : raw === "failed" ? "failed" : raw === "queued" ? "queued" : "processing";
  const logs = Array.isArray(body.logs) ? body.logs : [];
  const clips: EngineClip[] = (body.result?.clips ?? []).map((clip, index) => ({
    index,
    title: String(clip.video_title_for_youtube_short ?? clip.title ?? `Clip ${index + 1}`),
    description: String(clip.video_description_for_tiktok_instagram ?? clip.description ?? ""),
    videoPath: String(clip.video_url ?? ""),
    startSeconds: num(clip.start),
    endSeconds: num(clip.end),
    score: num(clip.score ?? clip.virality_score),
  }));
  return {
    status,
    logTail: logs.slice(-4).join("\n"),
    clips,
    error: status === "failed" ? logs.slice(-1)[0] ?? "The clip engine could not finish this video." : undefined,
  };
}

export async function downloadClip(videoPath: string) {
  if (!videoPath.startsWith("/videos/")) return null;
  const res = await fetch(`${clipperBase()}${videoPath}`, { headers: await headers(), signal: AbortSignal.timeout(120000) }).catch(() => null);
  if (!res || !res.ok) return null;
  return Buffer.from(await res.arrayBuffer());
}
