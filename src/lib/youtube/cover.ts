import "server-only";

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { createElement as h } from "react";
import { ImageResponse } from "next/og";

import { runFfmpeg } from "@/lib/youtube/media-probe";

/**
 * The cover (thumbnail) for a real video: a clear frame from the video itself with a few large words on it.
 * 1280x720 for normal videos, 1080x1920 for Shorts, always a JPEG under 2 MB.
 */

export interface Frame {
  atSec: number;
  jpeg: Buffer;
  /** 0-1 */
  luminance: number;
  contrast: number;
  /** Mean difference between neighbouring pixels: blurred and transition frames score low. */
  detail: number;
}

const GRID_W = 64;
const GRID_H = 64;

function measure(pixels: Buffer) {
  let sum = 0;
  let edges = 0;
  for (let i = 0; i < pixels.length; i += 1) {
    sum += pixels[i];
    if (i % GRID_W) edges += Math.abs(pixels[i] - pixels[i - 1]);
  }
  const mean = sum / pixels.length;
  let variance = 0;
  for (const value of pixels) variance += (value - mean) ** 2;
  return { luminance: mean / 255, contrast: Math.sqrt(variance / pixels.length) / 255, detail: edges / pixels.length / 255 };
}

async function frameAt(file: string, atSec: number): Promise<Frame | null> {
  const seek = ["-hide_banner", "-loglevel", "error", "-ss", String(Math.max(0, atSec)), "-i", file, "-frames:v", "1"];
  const [jpeg, gray] = await Promise.all([
    runFfmpeg([...seek, "-vf", "scale=1920:1920:force_original_aspect_ratio=decrease", "-q:v", "3", "-f", "image2pipe", "-vcodec", "mjpeg", "pipe:1"], 30_000),
    runFfmpeg([...seek, "-vf", `scale=${GRID_W}:${GRID_H}:flags=area`, "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"], 30_000),
  ]);
  if (!jpeg.ok || jpeg.stdout.length === 0 || gray.stdout.length < GRID_W * GRID_H) return null;
  return { atSec, jpeg: jpeg.stdout, ...measure(gray.stdout.subarray(0, GRID_W * GRID_H)) };
}

/** Best usable frames first. Dark, washed out and blank frames are left out unless nothing else exists. */
export async function pickFrames(file: string, durationSec: number, count = 5): Promise<Frame[]> {
  const points = [0.04, 0.12, 0.22, 0.32, 0.42, 0.52, 0.62, 0.72, 0.82, 0.92].map((part) => part * durationSec);
  const frames: Frame[] = [];
  for (let i = 0; i < points.length; i += 3) {
    for (const frame of await Promise.all(points.slice(i, i + 3).map((at) => frameAt(file, at)))) if (frame) frames.push(frame);
  }
  const usable = frames.filter((frame) => frame.luminance > 0.1 && frame.luminance < 0.92 && frame.contrast > 0.05);
  const score = (frame: Frame) => frame.contrast + frame.detail * 2 - Math.abs(frame.luminance - 0.48) * 0.5;
  return (usable.length ? usable : frames).sort((a, b) => score(b) - score(a)).slice(0, count);
}

/** True when the video opens on a black or blank frame, which is what people see before it plays. */
export async function opensBlank(file: string): Promise<boolean> {
  const first = await frameAt(file, 0);
  return first !== null && (first.luminance < 0.04 || first.contrast < 0.01);
}

/** Mono speech audio of the first 20 minutes, small enough to send to the writer. */
export async function speechAudio(file: string): Promise<Buffer | null> {
  const out = await runFfmpeg(["-hide_banner", "-loglevel", "error", "-t", "1200", "-i", file, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "24k", "-f", "mp3", "pipe:1"], 90_000);
  return out.ok && out.stdout.length > 2000 ? out.stdout : null;
}

let fontCache: Promise<ArrayBuffer> | null = null;
function font() {
  fontCache ??= readFile(path.join(process.cwd(), "assets", "fonts", "Outfit-Bold.ttf")).then((file) => file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
  return fontCache;
}

function wrapWords(text: string, perLine: number): string[] {
  const lines: string[] = [];
  for (const word of text.toUpperCase().split(/\s+/).filter(Boolean)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && (last + " " + word).length <= perLine) lines[lines.length - 1] = last + " " + word;
    else lines.push(word);
  }
  return lines.slice(0, 4);
}

export async function renderCover(frame: Buffer, text: string, vertical: boolean): Promise<Buffer> {
  const width = vertical ? 1080 : 1280;
  const height = vertical ? 1920 : 720;
  const lines = wrapWords(text, vertical ? 13 : 14);
  const longest = Math.max(...lines.map((line) => line.length), 1);
  const room = vertical ? 940 : 760;
  const size = Math.round(Math.min(vertical ? 168 : 132, room / (longest * 0.66), (vertical ? 760 : 540) / (lines.length * 1.08)));
  // Shorts: the words sit in the upper part, clear of YouTube's buttons and title at the bottom.
  const shade = vertical
    ? "linear-gradient(180deg, rgba(5,10,25,0.86) 0%, rgba(5,10,25,0.62) 34%, rgba(5,10,25,0) 58%)"
    : "linear-gradient(90deg, rgba(5,10,25,0.9) 0%, rgba(5,10,25,0.68) 42%, rgba(5,10,25,0) 76%)";
  const element = h(
    "div",
    { style: { width, height, display: "flex", position: "relative", background: "#050A19", fontFamily: "Outfit" } },
    h("img", { src: "data:image/jpeg;base64," + frame.toString("base64"), width, height, alt: "", style: { position: "absolute", left: 0, top: 0, width, height, objectFit: "cover" } }),
    h("div", { style: { position: "absolute", left: 0, top: 0, width, height, background: shade } }),
    h(
      "div",
      { style: { position: "absolute", left: vertical ? 70 : 64, top: vertical ? 230 : 0, width: room, height: vertical ? 860 : height, display: "flex", flexDirection: "column", justifyContent: vertical ? "flex-start" : "center" } },
      h("div", { style: { width: 130, height: 14, borderRadius: 7, background: "#FFC72C", marginBottom: 30 } }),
      ...lines.map((line, index) => h("div", { key: index, style: { display: "flex", fontSize: size, lineHeight: 1.08, fontWeight: 700, letterSpacing: -2, whiteSpace: "nowrap", color: index === lines.length - 1 && lines.length > 1 ? "#FFC72C" : "#FFFFFF" } }, line)),
    ),
  );
  const png = Buffer.from(await new ImageResponse(element, { width, height, fonts: [{ name: "Outfit", data: await font(), weight: 700, style: "normal" }] }).arrayBuffer());
  const dir = await mkdtemp(path.join(tmpdir(), "sozal-cover-"));
  try {
    const source = path.join(dir, "cover.png");
    await writeFile(source, png);
    const jpeg = await runFfmpeg(["-hide_banner", "-loglevel", "error", "-i", source, "-q:v", "3", "-f", "image2pipe", "-vcodec", "mjpeg", "pipe:1"], 30_000);
    if (!jpeg.ok || jpeg.stdout.length === 0) throw new Error("The thumbnail could not be saved.");
    return jpeg.stdout;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
