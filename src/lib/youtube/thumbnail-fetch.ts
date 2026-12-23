import "server-only";

import { spawn } from "node:child_process";
import { lookup } from "node:dns/promises";
import net from "node:net";

import { ffmpegBin } from "@/lib/creative/audio";
import { isGeneratedThumbUrl, resolveAnalysis, type ThumbnailAnalysis } from "@/lib/youtube/thumbnail-analysis";
import { isPrivateAddress } from "@/lib/youtube/address-guard";
import { parseFfmpegResolution } from "@/lib/youtube/schedule-meta";

/**
 * Downloads an uploaded thumbnail and measures it: pixel size, mean brightness and contrast (from a 64x36 grayscale
 * decode by ffmpeg, which the app already uses). Only public https images are fetched; private and local addresses
 * are refused. Results are cached in memory for 30 minutes.
 * shortcut: the DNS check and the fetch resolve separately, so a hostile DNS server could still rebind between them.
 * Move the fetch behind an egress proxy if untrusted users ever get to set thumbnail URLs.
 */

const MAX_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 6000;
const TTL_MS = 30 * 60 * 1000;
const cache = new Map<string, { at: number; value: ThumbnailAnalysis }>();

async function assertPublic(url: URL) {
  if (url.protocol !== "https:") throw new Error("only https images are checked");
  if (url.username || url.password) throw new Error("the URL contains credentials");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (addresses.length === 0 || addresses.some((entry) => isPrivateAddress(entry.address))) throw new Error("the address is not a public host");
}

async function download(start: string): Promise<{ buffer: Buffer; bytes: number }> {
  let current = new URL(start);
  for (let hop = 0; hop < 4; hop += 1) {
    await assertPublic(current);
    const response = await fetch(current, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: "image/*" } });
    if (response.status >= 300 && response.status < 400 && response.headers.get("location")) {
      current = new URL(response.headers.get("location") as string, current);
      continue;
    }
    if (!response.ok) throw new Error("HTTP " + response.status);
    const type = response.headers.get("content-type") ?? "";
    if (!/^image\//i.test(type)) throw new Error("not an image (" + (type || "no content type") + ")");
    const length = Number(response.headers.get("content-length") ?? 0);
    if (length > MAX_BYTES) throw new Error("file is larger than 8 MB");
    const chunks: Buffer[] = [];
    let total = 0;
    const reader = response.body?.getReader();
    if (!reader) throw new Error("empty response");
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_BYTES) {
        await reader.cancel();
        throw new Error("file is larger than 8 MB");
      }
      chunks.push(Buffer.from(value));
    }
    return { buffer: Buffer.concat(chunks), bytes: total };
  }
  throw new Error("too many redirects");
}

function decode(buffer: Buffer): Promise<{ stderr: string; pixels: Buffer }> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegBin(), ["-hide_banner", "-nostats", "-i", "pipe:0", "-frames:v", "1", "-vf", "scale=64:36:flags=area", "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"], { stdio: ["pipe", "pipe", "pipe"] });
    const out: Buffer[] = [];
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 15_000);
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => { if (stderr.length < 20000) stderr += chunk.toString("utf8"); });
    child.on("error", (error) => { clearTimeout(timer); reject(error); });
    child.on("close", () => { clearTimeout(timer); resolve({ stderr, pixels: Buffer.concat(out) }); });
    child.stdin.on("error", () => undefined);
    child.stdin.end(buffer);
  });
}

async function measure(url: string): Promise<ThumbnailAnalysis> {
  try {
    const { buffer, bytes } = await download(url);
    const { stderr, pixels } = await decode(buffer);
    const size = parseFfmpegResolution(stderr);
    if (!size || pixels.length < 64 * 36) return { kind: "unreachable", url, reason: "the file could not be decoded as an image." };
    const [width, height] = size.split("x").map(Number);
    let sum = 0;
    for (const value of pixels) sum += value;
    const mean = sum / pixels.length;
    let variance = 0;
    for (const value of pixels) variance += (value - mean) ** 2;
    return { kind: "image", url, width, height, luminance: Math.round((mean / 255) * 1000) / 1000, contrast: Math.round((Math.sqrt(variance / pixels.length) / 255) * 1000) / 1000, bytes };
  } catch (error) {
    return { kind: "unreachable", url, reason: (error instanceof Error ? error.message : "request failed") + "." };
  }
}

/** Analysis for one thumbnail URL (cached). Relative URLs and generated cards need no download. */
export async function analyseThumbnail(url: string | null | undefined): Promise<ThumbnailAnalysis> {
  const clean = (url ?? "").trim();
  if (!clean || isGeneratedThumbUrl(clean) || !/^https:\/\//i.test(clean)) return resolveAnalysis(clean);
  const hit = cache.get(clean);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = await measure(clean);
  if (cache.size > 500) cache.clear();
  cache.set(clean, { at: Date.now(), value });
  return value;
}

/** Measure every distinct image URL of these items (a few at a time) and attach the result. */
export async function withThumbnailAnalysis<T extends { thumbnailUrl: string | null; thumbnailAnalysis?: ThumbnailAnalysis | null }>(items: T[]): Promise<T[]> {
  const urls = [...new Set(items.map((item) => (item.thumbnailUrl ?? "").trim()).filter((url) => /^https:\/\//i.test(url) && !isGeneratedThumbUrl(url)))];
  const results = new Map<string, ThumbnailAnalysis>();
  for (let i = 0; i < urls.length; i += 5) {
    const batch = urls.slice(i, i + 5);
    const done = await Promise.all(batch.map((url) => analyseThumbnail(url)));
    batch.forEach((url, index) => results.set(url, done[index]));
  }
  return items.map((item) => ({ ...item, thumbnailAnalysis: results.get((item.thumbnailUrl ?? "").trim()) ?? null }));
}
