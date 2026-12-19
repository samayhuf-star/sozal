import "server-only";

import { execFile } from "node:child_process";
import { readFile as readAsset } from "node:fs/promises";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { createElement as h } from "react";
import { ImageResponse } from "next/og";

import { generateImage, writeSceneSvg } from "@/lib/autopilot/ai";
import type { Look } from "@/lib/autopilot/render";
import type { PlannedPost } from "@/lib/autopilot/types";
import { ffmpegBin, muxAudio, synthesizeMusic } from "@/lib/creative/audio";

const run = promisify(execFile);

export type SceneSource = "gemini-image" | "gemini-svg" | "local";

async function ffmpeg(args: string[], cwd: string) {
  try {
    await run(ffmpegBin(), ["-hide_banner", "-loglevel", "error", "-y", ...args], { cwd, maxBuffer: 32 * 1024 * 1024, timeout: 10 * 60_000 });
  } catch (error) {
    const err = error as NodeJS.ErrnoException & { stderr?: string };
    if (err.code === "ENOENT") throw new Error("ffmpeg is not installed on this server, so videos cannot be made.");
    throw new Error("ffmpeg failed: " + (err.stderr ?? err.message).slice(0, 300));
  }
}

/** Pull the <svg> element out of a model reply and strip anything that could load or run content. */
export function cleanSvg(raw: string): string | null {
  const start = raw.indexOf("<svg");
  const end = raw.lastIndexOf("</svg>");
  if (start < 0 || end < start) return null;
  let svg = raw.slice(start, end + "</svg>".length);
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/<(image|use)\b[^>]*>/gi, "")
    .replace(/<text[\s\S]*?<\/text>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, "")
    .replace(/(href|xlink:href)\s*=\s*("|')\s*(?!#)[^"']*\2/gi, "");
  if (!/viewBox\s*=/.test(svg)) svg = svg.replace("<svg", '<svg viewBox="0 0 1080 1920"');
  svg = svg.replace(/<svg([^>]*)>/, (_m, attrs: string) => '<svg' + attrs.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/g, "") + ' width="1080" height="1920">');
  return svg;
}


let fontCache: { name: string; data: ArrayBuffer; weight: 400 | 700; style: "normal" }[] | null = null;
async function fonts() {
  if (fontCache) return fontCache;
  const dir = path.join(process.cwd(), "assets", "fonts");
  const [bold, regular] = await Promise.all([readAsset(path.join(dir, "Outfit-Bold.ttf")), readAsset(path.join(dir, "Outfit-Regular.ttf"))]);
  const asBuffer = (buffer: Buffer) => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
  fontCache = [
    { name: "Outfit", data: asBuffer(bold), weight: 700, style: "normal" },
    { name: "Outfit", data: asBuffer(regular), weight: 400, style: "normal" },
  ];
  return fontCache;
}

/**
 * Caption layer for Gemini scene art: brand chip on top and the slide's heading/body low in the frame,
 * over a bottom-only gradient so the artwork stays visible (the generic overlay dimmed the whole frame).
 */
async function captionOverlay(slide: { heading: string; body: string }, look: Look, index: number, total: number) {
  const width = 1080;
  const height = 1920;
  const first = index === 0;
  const headingLen = slide.heading.length;
  const headingSize = Math.round((first ? 112 : 92) * (headingLen > 60 ? 0.7 : headingLen > 40 ? 0.82 : 1));
  const last = index === total - 1 && total > 1;
  const element = h(
    "div",
    { style: { width: "100%", height: "100%", display: "flex", position: "relative", fontFamily: "Outfit", color: "#ffffff" } },
    h("div", {
      style: {
        position: "absolute", left: 0, top: 0, width, height,
        background: "linear-gradient(180deg, rgba(0,0,0,0.35) 0%, rgba(0,0,0,0) 18%, rgba(0,0,0,0) 40%, rgba(0,0,0,0.55) 62%, rgba(0,0,0,0.82) 100%)",
      },
    }),
    h("div", { style: { position: "absolute", left: 0, top: 0, width: 20, height, background: look.colors.accent } }),
    h(
      "div",
      { style: { position: "absolute", left: 72, top: 120, display: "flex", alignItems: "center", gap: 18 } },
      look.logo
        ? h("img", { src: look.logo, alt: "", width: 80, height: 80, style: { borderRadius: 999, objectFit: "cover" } })
        : h("div", { style: { display: "flex", alignItems: "center", justifyContent: "center", width: 80, height: 80, borderRadius: 999, background: look.colors.accent, color: look.colors.background, fontSize: 38, fontWeight: 700 } }, look.brand.slice(0, 1).toUpperCase()),
      h("div", { style: { display: "flex", fontSize: 34, fontWeight: 700, textShadow: "0 2px 12px rgba(0,0,0,0.6)" } }, look.brand),
    ),
    h(
      "div",
      { style: { position: "absolute", left: 86, right: 86, bottom: 330, display: "flex", flexDirection: "column", gap: 26 } },
      h("div", { style: { display: "flex", width: 150, height: 12, borderRadius: 999, background: look.colors.accent } }),
      h("div", { style: { display: "flex", fontSize: headingSize, fontWeight: 700, lineHeight: 1.05, letterSpacing: -1, textShadow: "0 4px 24px rgba(0,0,0,0.65)" } }, slide.heading),
      slide.body ? h("div", { style: { display: "flex", fontSize: 46, lineHeight: 1.3, opacity: 0.94, textShadow: "0 2px 14px rgba(0,0,0,0.65)" } }, slide.body) : null,
    ),
    h(
      "div",
      { style: { position: "absolute", left: 86, right: 86, bottom: 200, display: "flex", justifyContent: "space-between", fontSize: 30, opacity: 0.85 } },
      h("div", { style: { display: "flex" } }, (index + 1) + " / " + total),
      h("div", { style: { display: "flex", fontWeight: 700, color: look.colors.accent } }, last ? "Download now" : ""),
    ),
  );
  const response = new ImageResponse(element, { width, height, fonts: await fonts() });
  return Buffer.from(await response.arrayBuffer());
}

function scenePrompt(post: PlannedPost, slide: { heading: string; body: string }, index: number, total: number, brand: string) {
  const base = post.videoPrompt || post.imagePrompt || post.topic;
  const role = index === 0 ? "an eye-catching opening hook scene" : index === total - 1 ? "a satisfying closing / call-to-action scene" : "a scene showing one feature or benefit";
  return (
    "Brand: " + brand + ". Topic: " + post.topic + ". Overall video idea: " + base + ". " +
    "Scene " + (index + 1) + " of " + total + " (" + role + "): " + slide.heading + (slide.body ? ". " + slide.body : "") + "."
  );
}

async function geminiImage(prompt: string): Promise<Buffer | null> {
  try {
    const image = await generateImage(prompt + ". Vertical 9:16 cinematic illustration, rich lighting, depth, vibrant colours, no text, no letters, no logos, no watermark.", "9:16");
    return image.body;
  } catch (error) {
    console.warn("[sozal] Gemini image scene unavailable, trying Gemini SVG art:", error instanceof Error ? error.message.slice(0, 160) : error);
    return null;
  }
}

async function geminiSvgPng(prompt: string, dir: string, name: string): Promise<Buffer | null> {
  try {
    const raw = await writeSceneSvg(
      "Create one vertical illustration as SVG markup with viewBox=\"0 0 1080 1920\" and width=\"1080\" height=\"1920\". " +
        prompt +
        " Style: polished modern flat-vector / gradient illustration with depth, soft shadows, glow and layered shapes; fill the whole canvas. " +
        "Keep the lower third a little darker and calmer so captions can sit on top. No text, no letters, no numbers, no logos. Return only the SVG, starting with <svg.",
    );
    const svg = cleanSvg(raw);
    if (!svg) return null;
    await writeFile(path.join(dir, name + ".svg"), svg);
    await ffmpeg(["-i", name + ".svg", "-vf", "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920", "-frames:v", "1", name + ".png"], dir);
    return await readFile(path.join(dir, name + ".png"));
  } catch (error) {
    console.warn("[sozal] Gemini SVG scene failed, using local artwork:", error instanceof Error ? error.message.slice(0, 160) : error);
    return null;
  }
}

/** Last-resort artwork drawn locally with ffmpeg: brand-coloured gradient, glows and a phone-like card. */
async function localArt(look: Look, index: number, dir: string, name: string): Promise<Buffer> {
  const bg = look.colors.background.replace("#", "0x");
  const accent = look.colors.accent.replace("#", "0x");
  const shift = (index * 260) % 900;
  await ffmpeg(
    [
      "-f", "lavfi", "-i", "color=c=" + bg + ":s=1080x1920",
      "-f", "lavfi", "-i", "color=c=" + accent + ":s=1080x1920",
      "-filter_complex",
      "[1:v]format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='255*clip(1-hypot(X-" + (300 + shift / 3) + ",Y-" + (500 + shift) + ")/900,0,1)*0.55'[glow];" +
        "[0:v][glow]overlay=0:0,drawbox=x=250:y=300:w=580:h=1180:color=white@0.08:t=fill,drawbox=x=250:y=300:w=580:h=1180:color=" + accent + "@0.7:t=6,format=rgb24",
      "-frames:v", "1", name + ".png",
    ],
    dir,
  );
  return readFile(path.join(dir, name + ".png"));
}

/**
 * Gemini-backed AI video (used when no fal.ai key is configured):
 * one bespoke 9:16 scene per slide from the Gemini key pool (Gemini image model first, then Gemini-drawn SVG art,
 * then local artwork), Ken Burns motion, crossfades, burned-in captions, and upbeat stereo music.
 */
export async function renderGeminiVideo(post: PlannedPost, look: Look): Promise<{ mp4: Buffer; sources: SceneSource[]; images: number }> {
  const dir = await mkdtemp(path.join(tmpdir(), "sozal-gemini-video-"));
  try {
    const slides = post.slides.length ? post.slides : [{ heading: post.title || look.brand, body: "" }];
    const sources: SceneSource[] = [];
    let images = 0;
    let imageApiDown = false;
    const inputs: string[] = [];
    const filters: string[] = [];
    const sceneSeconds = 3.6;
    const fade = 0.5;
    const fps = 30;
    const frames = Math.round(sceneSeconds * fps);

    for (const [index, slide] of slides.entries()) {
      const prompt = scenePrompt(post, slide, index, slides.length, look.brand);
      let art: Buffer | null = null;
      let source: SceneSource = "local";
      if (!imageApiDown) {
        art = await geminiImage(prompt);
        if (art) {
          source = "gemini-image";
          images += 1;
        } else {
          // Quota/billing failures repeat for every scene: stop calling the image model for this video.
          imageApiDown = true;
        }
      }
      if (!art) {
        art = await geminiSvgPng(prompt, dir, "svg" + index);
        if (art) source = "gemini-svg";
      }
      if (!art) art = await localArt(look, index, dir, "local" + index);
      sources.push(source);

      const ext = source === "gemini-image" ? "img" + index : "art" + index + ".png";
      await writeFile(path.join(dir, ext), art);
      const overlay = await captionOverlay(slide, look, index, slides.length);
      await writeFile(path.join(dir, "ov" + index + ".png"), overlay);

      const artIdx = inputs.filter((item) => item === "-i").length;
      inputs.push("-i", ext);
      const ovIdx = artIdx + 1;
      inputs.push("-loop", "1", "-framerate", String(fps), "-t", String(sceneSeconds), "-i", "ov" + index + ".png");
      // Alternate slow push-in and slow pull-out with a slight pan for a Ken Burns feel.
      const zoom = index % 2 === 0
        ? "z='min(1.0+0.0011*on,1.12)'"
        : "z='max(1.12-0.0011*on,1.0)'";
      const pan = index % 3 === 1 ? "x='iw/2-(iw/zoom/2)+ (on/" + frames + ")*40'" : "x='iw/2-(iw/zoom/2)'";
      filters.push(
        "[" + artIdx + ":v]scale=2160:3840:force_original_aspect_ratio=increase,crop=2160:3840," +
          "zoompan=" + zoom + ":" + pan + ":y='ih/2-(ih/zoom/2)':d=" + frames + ":s=1080x1920:fps=" + fps + ",setsar=1,format=yuv420p[bg" + index + "];" +
          "[" + ovIdx + ":v]scale=1080:1920,format=rgba,fade=t=in:st=0.15:d=0.45:alpha=1[ov" + index + "];" +
          "[bg" + index + "][ov" + index + "]overlay=0:0:shortest=1,trim=duration=" + sceneSeconds + ",setpts=PTS-STARTPTS,fps=" + fps + ",format=yuv420p[s" + index + "]",
      );
    }

    let last = "s0";
    let offset = sceneSeconds;
    const transitions = ["fade", "slideleft", "smoothup", "circleopen", "wiperight"];
    for (let i = 1; i < slides.length; i += 1) {
      const label = "x" + i;
      filters.push("[" + last + "][s" + i + "]xfade=transition=" + transitions[i % transitions.length] + ":duration=" + fade + ":offset=" + (offset - fade).toFixed(2) + "[" + label + "]");
      last = label;
      offset += sceneSeconds - fade;
    }
    const total = slides.length === 1 ? sceneSeconds : offset;
    const silent = path.join(dir, "silent.mp4");
    await ffmpeg(
      [
        ...inputs,
        "-filter_complex", filters.join(";") + ";[" + last + "]fade=t=in:st=0:d=0.3,fade=t=out:st=" + Math.max(0, total - 0.4).toFixed(2) + ":d=0.4,format=yuv420p[vout]",
        "-map", "[vout]", "-t", total.toFixed(2),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p", "-r", String(fps), "-an",
        "-movflags", "+faststart", silent,
      ],
      dir,
    );
    const wav = path.join(dir, "music.wav");
    const seed = Array.from(look.brand + "|" + post.index + "|" + post.topic).reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
    await synthesizeMusic({ durationSec: total, bpm: 124, seed, outPath: wav });
    const out = path.join(dir, "reel.mp4");
    await muxAudio({ videoPath: silent, audioPath: wav, outPath: out });
    return { mp4: await readFile(out), sources, images };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
