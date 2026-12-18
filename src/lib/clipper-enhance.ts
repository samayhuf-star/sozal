/**
 * Post-processing for generated Shorts: fast procedural music ducked under speech, hypergraphics overlays
 * (branded hook banner + animated progress bar) and a branded 9:16 PNG thumbnail.
 *
 * ffmpeg runs one job at a time (single-concurrency queue) to stay inside the container's RAM. Results are cached
 * on disk under storage/clips/<jobId>/. Every public entry point resolves to null on failure so callers can fall
 * back to the engine's original MP4.
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { ffmpegBin, synthesizeMusic } from "@/lib/creative/audio";

const run = promisify(execFile);

export const WIDTH = 1080;
export const HEIGHT = 1920;
export const MUSIC_BPM = 132; // inside the 128-136 BPM range
export const MUSIC_VOLUME = 0.15; // base music level under speech (sidechain ducks it further)

export type EnhanceOptions = { fastMusic: boolean; hypergraphics: boolean; autoThumbnail: boolean };

// ---------- queue: one ffmpeg job at a time ----------

export function createSerialQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    add<T>(task: () => Promise<T>): Promise<T> {
      const result = tail.then(task, task);
      tail = result.catch(() => undefined);
      return result;
    },
  };
}

const queue = createSerialQueue();
const inflight = new Map<string, Promise<unknown>>();

/** Run `task` through the shared queue; concurrent callers with the same key share one run. */
function once<T>(key: string, task: () => Promise<T>): Promise<T> {
  const pending = inflight.get(key) as Promise<T> | undefined;
  if (pending) return pending;
  const job = queue.add(task).finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

// ---------- pure helpers ----------

export function clipDir(jobId: string) {
  return path.join(process.cwd(), "storage", "clips", jobId.replace(/[^\w-]/g, "_"));
}

const FONT_CANDIDATES = [
  "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
  "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
  "/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf",
  "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf",
  "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
  "/usr/share/fonts/liberation/LiberationSans-Bold.ttf",
  "/Library/Fonts/Arial Bold.ttf",
];

export function detectFont(exists: (p: string) => boolean = existsSync, candidates: string[] = FONT_CANDIDATES): string | null {
  const override = process.env.CLIP_FONT_FILE;
  if (override && exists(override)) return override;
  return candidates.find((p) => exists(p)) ?? null;
}

/** Escape a value (path, expression) for use inside a filtergraph option: \ ' : , ; [ ] and = are special. */
export function escapeFilterValue(value: string) {
  return value.replace(/[\\':,;[\]=]/g, (c) => `\\${c}`);
}

/** Make arbitrary text safe to render: drop control characters and collapse whitespace. */
export function sanitizeText(text: string) {
  return text.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Escape text for drawtext's inline `text=` option (when a textfile is not used):
 * backslash, single quote, colon, percent (expansion) and filtergraph separators.
 */
export function escapeDrawtext(text: string) {
  return sanitizeText(text)
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\u2019") // typographic apostrophe: avoids shell/filtergraph quote nesting
    .replace(/:/g, "\\:")
    .replace(/%/g, "\\%")
    .replace(/[,;[\]]/g, (c) => `\\${c}`);
}

/** Word-wrap to at most `maxLines` lines of `maxChars`, ending in an ellipsis if text was cut. */
export function wrapHook(text: string, maxChars: number, maxLines: number) {
  const words = sanitizeText(text).split(" ").filter(Boolean);
  const lines: string[] = [];
  let current = "";
  let i = 0;
  for (; i < words.length; i++) {
    let word = words[i];
    if (word.length > maxChars) word = `${word.slice(0, maxChars - 1)}\u2026`;
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxChars) {
      current = next;
      continue;
    }
    lines.push(current);
    current = word;
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && current) {
    lines.push(current);
    i = words.length;
  }
  const out = lines.slice(0, maxLines);
  const truncated = i < words.length;
  if (truncated && out.length) {
    const last = out[out.length - 1];
    out[out.length - 1] = `${last.length >= maxChars ? last.slice(0, maxChars - 1) : last}\u2026`.replace(/\u2026{2,}/g, "\u2026");
  }
  return out;
}

type TextLayer = { file: string; size: number; x: string; y: number; color: string };

function drawtextFilter(font: string, layer: TextLayer, extra = "") {
  return `drawtext=fontfile='${escapeFilterValue(font)}':textfile='${escapeFilterValue(layer.file)}':expansion=none:fontsize=${layer.size}:fontcolor=${layer.color}:x=${layer.x}:y=${layer.y}${extra}`;
}

export type TextFiles = { brand: string; hook: string[] };

/** The text files (name -> content) that the filtergraphs reference. Written by the caller. */
export function overlayTexts(brand: string, hookTitle: string, hookChars = 30, hookLines = 2) {
  return { brand: sanitizeText(brand).slice(0, 28).toUpperCase() || "SOZAL", hook: wrapHook(hookTitle, hookChars, hookLines) };
}

/** Video filter chain for hypergraphics on a 1080x1920 clip: top banner (y 70-210) + animated bottom progress bar. */
export function buildHypergraphicsFilter(input: { font: string; durationSec: number; brandFile: string; hookFiles: string[] }) {
  const d = Math.max(1, input.durationSec).toFixed(3);
  const chain: string[] = [
    `[0:v]scale=${WIDTH}:${HEIGHT}:force_original_aspect_ratio=increase,crop=${WIDTH}:${HEIGHT},setsar=1`,
    // top pill, kept above the burned-in captions
    `drawbox=x=48:y=70:w=${WIDTH - 96}:h=140:color=black@0.55:t=fill`,
    `drawbox=x=48:y=70:w=10:h=140:color=0x7c5cff:t=fill`,
    drawtextFilter(input.font, { file: input.brandFile, size: 24, x: "78", y: 80, color: "0xb9a8ff" }),
    ...input.hookFiles.slice(0, 2).map((file, i) => drawtextFilter(input.font, { file, size: 38, x: "78", y: 112 + i * 46, color: "white" })),
    // progress bar track
    `drawbox=x=0:y=${HEIGHT - 70}:w=${WIDTH}:h=12:color=white@0.25:t=fill`,
  ];
  const base = `${chain.join(",")}[base]`;
  // drawbox cannot animate (its `t` is thickness), so the growing bar is an overlay whose x follows time.
  const bar = `color=c=0x7c5cff:s=${WIDTH}x12:r=30:d=${d}[bar]`;
  const over = `[base][bar]overlay=x='-w+w*min(1\\,t/${d})':y=${HEIGHT - 70}:eval=frame:shortest=0[vout]`;
  return [base, bar, over];
}

/** Audio graph: music (input 1) under the voice (input 0), ducked by sidechain. Without voice: music alone. */
export function buildAudioMixFilter(input: { hasVoice: boolean; durationSec: number }) {
  const fadeStart = Math.max(0, input.durationSec - 1).toFixed(3);
  if (!input.hasVoice) {
    return [`[1:a]volume=0.5,afade=t=in:d=0.5,afade=t=out:st=${fadeStart}:d=1,aformat=sample_fmts=fltp:channel_layouts=stereo[aout]`];
  }
  return [
    `[0:a]aformat=sample_fmts=fltp:channel_layouts=stereo,asplit=2[voice][sc]`,
    `[1:a]volume=${MUSIC_VOLUME}[mus]`,
    `[mus][sc]sidechaincompress=threshold=0.03:ratio=8:attack=5:release=300[ducked]`,
    `[voice][ducked]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95,afade=t=out:st=${fadeStart}:d=1[aout]`,
  ];
}

/** Full ffmpeg argv for the enhanced MP4. */
export function buildEnhanceArgs(input: {
  rawPath: string;
  musicPath: string | null;
  outPath: string;
  durationSec: number;
  hasVoice: boolean;
  hypergraphics: { font: string; brandFile: string; hookFiles: string[] } | null;
}) {
  const args = ["-hide_banner", "-nostats", "-y", "-i", input.rawPath];
  if (input.musicPath) args.push("-i", input.musicPath);
  const graph: string[] = [];
  if (input.hypergraphics) graph.push(...buildHypergraphicsFilter({ ...input.hypergraphics, durationSec: input.durationSec }));
  if (input.musicPath) graph.push(...buildAudioMixFilter({ hasVoice: input.hasVoice, durationSec: input.durationSec }));
  if (graph.length) args.push("-filter_complex", graph.join(";"));
  args.push("-map", input.hypergraphics ? "[vout]" : "0:v:0");
  if (input.musicPath) args.push("-map", "[aout]");
  else if (input.hasVoice) args.push("-map", "0:a:0");
  if (input.hypergraphics) args.push("-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p");
  else args.push("-c:v", "copy");
  if (input.musicPath || input.hasVoice) args.push("-c:a", "aac", "-b:a", "160k", "-ar", "44100");
  args.push("-t", input.durationSec.toFixed(3), "-movflags", "+faststart", input.outPath);
  return args;
}

/** ffmpeg argv for the 1080x1920 branded PNG thumbnail (single frame + overlays). */
export function buildThumbnailArgs(input: { rawPath: string; atSec: number; outPath: string; font: string | null; brandFile: string; hookFiles: string[] }) {
  const chain = [
    `scale=${WIDTH}:${HEIGHT}:force_original_aspect_ratio=increase`,
    `crop=${WIDTH}:${HEIGHT}`,
    `setsar=1`,
    `unsharp=5:5:0.8:5:5:0.0`,
    // dark bands for legible text
    `drawbox=x=0:y=${HEIGHT - 640}:w=${WIDTH}:h=640:color=black@0.55:t=fill`,
    `drawbox=x=60:y=${HEIGHT - 420}:w=12:h=${Math.max(1, Math.min(2, input.hookFiles.length)) * 100 + 20}:color=0x7c5cff:t=fill`,
  ];
  if (input.font) {
    chain.push(drawtextFilter(input.font, { file: input.brandFile, size: 40, x: "60", y: 110, color: "white" }, ":box=1:boxcolor=0x7c5cff@0.95:boxborderw=22"));
    input.hookFiles.slice(0, 3).forEach((file, i) => chain.push(drawtextFilter(input.font!, { file, size: 70, x: "100", y: HEIGHT - 410 + i * 100, color: "white" }, ":shadowcolor=black@0.8:shadowx=3:shadowy=3")));
  }
  return ["-hide_banner", "-nostats", "-y", "-ss", Math.max(0, input.atSec).toFixed(2), "-i", input.rawPath, "-frames:v", "1", "-update", "1", "-vf", chain.join(","), input.outPath];
}

export function thumbnailTime(durationSec: number) {
  return durationSec > 0 ? Math.min(1.5, durationSec * 0.2) : 1.5;
}

/** Pick the enhanced file when it is available, else the raw one. Never throws. */
export async function withFallback<T>(enhance: () => Promise<T | null>, raw: () => Promise<T | null>): Promise<{ value: T | null; enhanced: boolean }> {
  try {
    const value = await enhance();
    if (value !== null) return { value, enhanced: true };
  } catch {
    // fall through to the engine's original clip
  }
  return { value: await raw().catch(() => null), enhanced: false };
}

// ---------- ffmpeg-backed pipeline ----------

function seedFrom(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

async function ff(args: string[]) {
  await run(ffmpegBin(), args, { maxBuffer: 32 * 1024 * 1024, timeout: 180_000 });
}

async function probe(file: string): Promise<{ durationSec: number; hasAudio: boolean }> {
  const bin = process.env.FFPROBE_PATH || "ffprobe";
  const { stdout } = await run(bin, ["-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "json", file], { timeout: 30_000 });
  const data = JSON.parse(stdout) as { format?: { duration?: string }; streams?: Array<{ codec_type?: string }> };
  const durationSec = Number(data.format?.duration);
  return { durationSec: Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0, hasAudio: Boolean(data.streams?.some((s) => s.codec_type === "audio")) };
}

async function fileOk(file: string) {
  try {
    return (await stat(file)).size > 0;
  } catch {
    return false;
  }
}

export type ClipRef = { jobId: string; index: number; title: string; brand: string; fetchRaw: () => Promise<Buffer | null> };

async function ensureRaw(ref: ClipRef, dir: string) {
  const rawPath = path.join(dir, `raw-${ref.index}.mp4`);
  if (await fileOk(rawPath)) return rawPath;
  const body = await ref.fetchRaw();
  if (!body || body.length === 0) throw new Error("raw clip unavailable");
  await mkdir(dir, { recursive: true });
  const tmp = `${rawPath}.${process.pid}.tmp`;
  await writeFile(tmp, body);
  await rename(tmp, rawPath);
  return rawPath;
}

async function writeTexts(dir: string, index: number, brand: string, title: string, hookChars: number, hookLines: number) {
  const texts = overlayTexts(brand, title, hookChars, hookLines);
  const brandFile = path.join(dir, `brand-${index}.txt`);
  await writeFile(brandFile, texts.brand);
  const hookFiles: string[] = [];
  for (let i = 0; i < texts.hook.length; i++) {
    const file = path.join(dir, `hook-${index}-${i}.txt`);
    await writeFile(file, texts.hook[i]);
    hookFiles.push(file);
  }
  return { brandFile, hookFiles };
}

/** Path of the enhanced MP4 (built once, then cached), or null if enhancement is off or failed. */
export function enhancedClipPath(ref: ClipRef, options: Pick<EnhanceOptions, "fastMusic" | "hypergraphics">): Promise<string | null> {
  if (!options.fastMusic && !options.hypergraphics) return Promise.resolve(null);
  const flags = `${options.fastMusic ? "m" : ""}${options.hypergraphics ? "h" : ""}`;
  const dir = clipDir(ref.jobId);
  const outPath = path.join(dir, `enhanced-${ref.index}-${flags}.mp4`);
  return once(`mp4:${ref.jobId}:${ref.index}:${flags}`, async () => {
    try {
      if (await fileOk(outPath)) return outPath;
      const rawPath = await ensureRaw(ref, dir);
      const info = await probe(rawPath);
      const durationSec = info.durationSec || 29;
      let hyper: { font: string; brandFile: string; hookFiles: string[] } | null = null;
      if (options.hypergraphics) {
        const font = detectFont();
        if (font) hyper = { font, ...(await writeTexts(dir, ref.index, ref.brand, ref.title, 30, 2)) };
      }
      let musicPath: string | null = null;
      if (options.fastMusic) {
        musicPath = path.join(dir, `music-${ref.index}.wav`);
        if (!(await fileOk(musicPath))) {
          await synthesizeMusic({ durationSec: Math.ceil(durationSec) + 1, bpm: MUSIC_BPM, seed: seedFrom(`${ref.jobId}:${ref.index}`), outPath: musicPath });
          await rm(`${musicPath}.raw.wav`, { force: true });
          await rm(`${musicPath}.pass1.wav`, { force: true });
        }
      }
      if (!hyper && !musicPath) return null;
      const tmp = path.join(dir, `enhanced-${ref.index}-${flags}.tmp.mp4`);
      await ff(buildEnhanceArgs({ rawPath, musicPath, outPath: tmp, durationSec, hasVoice: info.hasAudio, hypergraphics: hyper }));
      await rename(tmp, outPath);
      return outPath;
    } catch (error) {
      console.error(`[clipper-enhance] mp4 ${ref.jobId}/${ref.index} failed:`, error instanceof Error ? error.message : error);
      await rm(path.join(dir, `enhanced-${ref.index}-${flags}.tmp.mp4`), { force: true }).catch(() => undefined);
      return null;
    }
  });
}

/** Path of the branded 1080x1920 PNG thumbnail (built once, then cached), or null on failure. */
export function thumbnailPath(ref: ClipRef): Promise<string | null> {
  const dir = clipDir(ref.jobId);
  const outPath = path.join(dir, `thumb-${ref.index}.png`);
  return once(`thumb:${ref.jobId}:${ref.index}`, async () => {
    try {
      if (await fileOk(outPath)) return outPath;
      const rawPath = await ensureRaw(ref, dir);
      const info = await probe(rawPath).catch(() => ({ durationSec: 0, hasAudio: false }));
      const texts = await writeTexts(dir, ref.index, ref.brand, ref.title, 17, 3);
      const tmp = path.join(dir, `thumb-${ref.index}.tmp.png`);
      await ff(buildThumbnailArgs({ rawPath, atSec: thumbnailTime(info.durationSec), outPath: tmp, font: detectFont(), brandFile: texts.brandFile, hookFiles: texts.hookFiles }));
      await rename(tmp, outPath);
      return outPath;
    } catch (error) {
      console.error(`[clipper-enhance] thumb ${ref.jobId}/${ref.index} failed:`, error instanceof Error ? error.message : error);
      return null;
    }
  });
}

/** Fire-and-forget: warm the caches for every clip of a finished job (serialized by the queue). */
export function prepareJobInBackground(refs: ClipRef[], options: EnhanceOptions) {
  void (async () => {
    for (const ref of refs) {
      await enhancedClipPath(ref, options);
      if (options.autoThumbnail) await thumbnailPath(ref);
    }
  })().catch(() => undefined);
}
