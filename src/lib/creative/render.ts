/**
 * Render a CreativeSpec to a GIF and/or MP4 (with music) and a first-frame PNG.
 *
 * Engine: HyperFrames (HTML + GSAP in headless Chromium) when HYPERFRAMES_BIN points at an installed CLI and
 * Node is 22+; otherwise, or if it fails or times out, the ffmpeg-only engine renders the same spec.
 * One render runs at a time per process (Chromium is heavy and the prod container has 1500 MB).
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { ffmpegBin, muxAudio, normaliseLoudness, synthesizeMusic } from "@/lib/creative/audio";
import { compositionHtml } from "@/lib/creative/composition";
import { renderFfmpegBase } from "@/lib/creative/ffmpeg-engine";
import { shortSoundtrack } from "@/lib/creative/shorts-audio";
import { shortCompositionHtml } from "@/lib/creative/shorts-composition";
import { shortTimeline, type ShortSpec } from "@/lib/creative/shorts-spec";
import { GIF_LIMITS, type CreativeSpec } from "@/lib/creative/spec";

const run = promisify(execFile);

export type RenderEngine = "hyperframes" | "ffmpeg";

export type RenderResult = {
  engine: RenderEngine;
  gif?: Buffer;
  /** MP4 with music (Reel, or the GIF's loop for networks that do not take GIF files). */
  mp4?: Buffer;
  thumbnailPng: Buffer;
  durationSec: number;
  hasAudio: boolean;
  warnings: string[];
};

let tail: Promise<unknown> = Promise.resolve();

/** FIFO mutex: renders queue up behind each other. */
export function withRenderLock<T>(work: () => Promise<T>): Promise<T> {
  const next = tail.then(work, work);
  tail = next.catch(() => undefined);
  return next;
}

export function hyperframesBin() {
  if (process.env.CREATIVE_ENGINE === "ffmpeg") return null;
  const bin = process.env.HYPERFRAMES_BIN;
  if (!bin || !existsSync(bin)) return null;
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 22 && !process.env.HYPERFRAMES_ALLOW_OLD_NODE) return null;
  return bin;
}

function gsapPath() {
  const candidates = [process.env.CREATIVE_GSAP_PATH, path.join(process.cwd(), "node_modules", "gsap", "dist", "gsap.min.js"), "/opt/hyperframes/node_modules/gsap/dist/gsap.min.js"];
  return candidates.find((candidate): candidate is string => Boolean(candidate && existsSync(candidate))) ?? null;
}

function fontDir() {
  return process.env.CREATIVE_FONT_DIR || path.join(process.cwd(), "assets", "fonts");
}

async function ff(args: string[], timeout = 180_000) {
  await run(ffmpegBin(), ["-hide_banner", "-loglevel", "error", "-y", ...args], { maxBuffer: 16 * 1024 * 1024, timeout });
}

async function renderHyperframesBase(html: string, fps: number, dir: string, outPath: string, timeoutMs = 4 * 60_000) {
  const bin = hyperframesBin();
  const gsap = gsapPath();
  if (!bin || !gsap) throw new Error("HyperFrames is not installed here.");
  const project = path.join(dir, "project");
  await mkdir(path.join(project, "fonts"), { recursive: true });
  await copyFile(gsap, path.join(project, "gsap.min.js"));
  for (const file of ["Outfit-Bold.ttf", "Outfit-Regular.ttf"]) await copyFile(path.join(fontDir(), file), path.join(project, "fonts", file));
  await writeFile(path.join(project, "index.html"), html);
  await writeFile(path.join(project, "meta.json"), JSON.stringify({ id: "creative", name: "creative" }));
  const env = {
    ...process.env,
    HYPERFRAMES_NO_TELEMETRY: "1",
    HYPERFRAMES_NO_UPDATE_CHECK: "1",
    HYPERFRAMES_SKIP_SKILLS: "1",
    HYPERFRAMES_CHROME_SANDBOX: "0",
    PRODUCER_LOW_MEMORY_MODE: "1",
    HYPERFRAMES_BROWSER_PATH: process.env.HYPERFRAMES_BROWSER_PATH || "/usr/bin/chromium",
  };
  await run(bin, ["render", project, "-o", outPath, "-w", "1", "-f", String(fps), "--quiet"], { env, timeout: timeoutMs, killSignal: "SIGKILL", maxBuffer: 8 * 1024 * 1024, cwd: dir });
  if (!existsSync(outPath)) throw new Error("HyperFrames produced no file.");
  return outPath;
}

/** Convert a video to an optimised GIF, shrinking until it fits the size cap. */
async function toGif(videoPath: string, dir: string, durationSec: number, warnings: string[]) {
  const steps = [
    { fps: 20, width: 1080, colors: 128 },
    { fps: 15, width: 1080, colors: 128 },
    { fps: 15, width: 900, colors: 96 },
    { fps: 12, width: 720, colors: 64 },
    { fps: 10, width: 600, colors: 48 },
  ];
  for (const step of steps) {
    const out = path.join(dir, `out-${step.width}-${step.fps}.gif`);
    const vf = `fps=${step.fps},scale=${step.width}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=${step.colors}:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`;
    await ff(["-i", videoPath, "-t", String(durationSec), "-vf", vf, "-loop", "0", out]);
    if ((await stat(out)).size <= GIF_LIMITS.maxBytes) return readFile(out);
    warnings.push(`GIF was over 8 MB at ${step.width}px/${step.fps}fps/${step.colors} colours; shrinking.`);
  }
  throw new Error("Could not fit the GIF under 8 MB.");
}

export async function renderCreative(spec: CreativeSpec, options: { preferEngine?: RenderEngine } = {}): Promise<RenderResult> {
  return withRenderLock(async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "sozal-creative-"));
    const warnings: string[] = [];
    try {
      const base = path.join(dir, "base.mp4");
      let engine: RenderEngine = "ffmpeg";
      if (options.preferEngine !== "ffmpeg" && hyperframesBin()) {
        try {
          await renderHyperframesBase(compositionHtml(spec), spec.fps, dir, base);
          engine = "hyperframes";
        } catch (error) {
          warnings.push(`HyperFrames failed, used ffmpeg instead: ${(error instanceof Error ? error.message : String(error)).slice(0, 200)}`);
        }
      }
      if (engine === "ffmpeg") await renderFfmpegBase(spec, dir, base);

      let mp4Path = base;
      let hasAudio = false;
      if (spec.music) {
        const wav = path.join(dir, "music.wav");
        await synthesizeMusic({ durationSec: spec.durationSec, bpm: spec.bpm, seed: spec.seed, outPath: wav });
        mp4Path = path.join(dir, "final.mp4");
        await muxAudio({ videoPath: base, audioPath: wav, outPath: mp4Path });
        hasAudio = true;
      }
      const thumb = path.join(dir, "thumb.png");
      await ff(["-i", base, "-frames:v", "1", "-vf", "scale=1080:-1", thumb]);
      const gif = spec.format === "GIF" ? await toGif(base, dir, spec.durationSec, warnings) : undefined;
      return { engine, gif, mp4: await readFile(mp4Path), thumbnailPng: await readFile(thumb), durationSec: spec.durationSec, hasAudio, warnings };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}

/**
 * Render a Short to an MP4 with its soundtrack. There is no plain-ffmpeg fallback on purpose: without the
 * motion-graphics engine the result would be a slideshow, so the post fails with a clear message instead.
 */
export async function renderShort(spec: ShortSpec): Promise<{ mp4: Buffer; durationSec: number }> {
  return withRenderLock(async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "sozal-short-"));
    try {
      const { durationSec } = shortTimeline(spec);
      const base = path.join(dir, "base.mp4");
      await renderHyperframesBase(shortCompositionHtml(spec), spec.fps, dir, base, 15 * 60_000);
      const raw = path.join(dir, "raw.wav");
      const wav = path.join(dir, "music.wav");
      const out = path.join(dir, "short.mp4");
      await writeFile(raw, shortSoundtrack(spec));
      await normaliseLoudness({ rawPath: raw, durationSec, outPath: wav });
      await muxAudio({ videoPath: base, audioPath: wav, outPath: out });
      return { mp4: await readFile(out), durationSec };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}
