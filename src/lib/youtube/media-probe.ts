import "server-only";

import { execFile } from "node:child_process";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { ffmpegBin } from "@/lib/creative/audio";
import { localPath, r2Configured } from "@/lib/storage";
import { parseFfmpegDuration, parseFfmpegResolution } from "@/lib/youtube/schedule-meta";

/**
 * Real metadata read from the stored video file of a scheduled post (duration, resolution, a preview frame).
 * Nothing is written back to the database; results are cached in memory and in /tmp keyed by asset id + size.
 */

export interface ProbedMedia {
  durationSec: number | null;
  resolution: string | null;
}

const CACHE_DIR = path.join(os.tmpdir(), "sozal-schedule-media");
const probeCache = new Map<string, ProbedMedia>();
const inflightThumb = new Map<string, Promise<Buffer | null>>();

export function runFfmpeg(args: string[], timeoutMs: number): Promise<{ ok: boolean; stdout: Buffer; stderr: string }> {
  return new Promise((resolve) => {
    execFile(ffmpegBin(), args, { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024, encoding: "buffer" }, (error, stdout, stderr) => {
      resolve({ ok: !error, stdout: Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout ?? ""), stderr: Buffer.isBuffer(stderr) ? stderr.toString("utf8") : String(stderr ?? "") });
    });
  });
}

/** Local path of a stored asset, or null when it is only in remote storage / missing. */
export async function localFile(storageKey: string): Promise<string | null> {
  if (r2Configured()) return null;
  const file = localPath(storageKey);
  try {
    const info = await stat(file);
    return info.isFile() ? file : null;
  } catch {
    return null;
  }
}

export async function probeMedia(assetId: string, storageKey: string, sizeBytes: number): Promise<ProbedMedia> {
  const key = `${assetId}-${sizeBytes}`;
  const hit = probeCache.get(key);
  if (hit) return hit;
  const file = await localFile(storageKey);
  if (!file) return { durationSec: null, resolution: null };
  // ffmpeg -i with no output prints the container info on stderr and exits non-zero; that is expected.
  const { stderr } = await runFfmpeg(["-hide_banner", "-i", file], 15_000);
  const result = { durationSec: parseFfmpegDuration(stderr), resolution: parseFfmpegResolution(stderr) };
  if (result.durationSec !== null || result.resolution !== null) probeCache.set(key, result);
  return result;
}

/** A JPEG frame (~1 s in, max 360 px wide) of the stored video, cached in /tmp. Null if it cannot be made. */
export async function thumbnailFor(assetId: string, storageKey: string, sizeBytes: number): Promise<Buffer | null> {
  const cacheFile = path.join(CACHE_DIR, `${assetId.replace(/[^\w-]/g, "_")}-${sizeBytes}.jpg`);
  try {
    return await readFile(cacheFile);
  } catch {
    // not cached yet
  }
  const pending = inflightThumb.get(cacheFile);
  if (pending) return pending;
  const job = (async () => {
    const file = await localFile(storageKey);
    if (!file) return null;
    let out = await runFfmpeg(["-hide_banner", "-loglevel", "error", "-ss", "1", "-i", file, "-frames:v", "1", "-vf", "scale=360:-2", "-q:v", "4", "-f", "image2pipe", "-vcodec", "mjpeg", "pipe:1"], 20_000);
    if (!out.ok || out.stdout.length === 0) {
      out = await runFfmpeg(["-hide_banner", "-loglevel", "error", "-i", file, "-frames:v", "1", "-vf", "scale=360:-2", "-q:v", "4", "-f", "image2pipe", "-vcodec", "mjpeg", "pipe:1"], 20_000);
    }
    if (!out.ok || out.stdout.length === 0) return null;
    await mkdir(CACHE_DIR, { recursive: true }).catch(() => undefined);
    await writeFile(cacheFile, out.stdout).catch(() => undefined);
    return out.stdout;
  })().finally(() => inflightThumb.delete(cacheFile));
  inflightThumb.set(cacheFile, job);
  return job;
}
