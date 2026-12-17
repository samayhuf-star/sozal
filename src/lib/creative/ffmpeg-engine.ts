/**
 * Fallback engine: the same CreativeSpec rendered with ffmpeg filters only (gradients, drawbox, drawtext).
 * Used when HyperFrames (Chromium) is not installed or fails. Same scenes, same timings, same first-frame hook.
 */
import { execFile } from "node:child_process";
import { writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { ffmpegBin } from "@/lib/creative/audio";
import { plainText, sceneTimings, wrapLines, type CreativeSpec } from "@/lib/creative/spec";

const run = promisify(execFile);

function hex(color: string) {
  return `0x${color.replace("#", "")}`;
}

function mix(color: string, other: string, amount: number) {
  const a = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  const b = [1, 3, 5].map((i) => parseInt(other.slice(i, i + 2), 16));
  return `0x${a.map((v, i) => Math.round(v + (b[i] - v) * amount).toString(16).padStart(2, "0")).join("")}`;
}

function fontPath(weight: "Bold" | "Regular") {
  return process.env.CREATIVE_FONT_DIR ? path.join(process.env.CREATIVE_FONT_DIR, `Outfit-${weight}.ttf`) : path.join(process.cwd(), "assets", "fonts", `Outfit-${weight}.ttf`);
}

/** Build the filter script and text files. Exported so tests can inspect the graph without running ffmpeg. */
export function buildFilterScript(spec: CreativeSpec, textFile: (name: string, text: string) => string) {
  const { width: W, height: H, fps, durationSec: D, colors } = spec;
  const reel = spec.format === "REEL";
  const pad = 76;
  const bar = reel ? H - 300 : H - 90;
  const sections = sceneTimings(spec);
  const bold = fontPath("Bold");
  const regular = fontPath("Regular");
  const filters: string[] = [];
  const dark = mix(colors.background, "#000000", 0.6);
  const glow = mix(colors.background, colors.accent, 0.28);
  filters.push(`gradients=s=${W}x${H}:c0=${hex(colors.background)}:c1=${glow}:c2=${dark}:nb_colors=3:speed=0.015:seed=${spec.seed % 9999}:rate=${fps}:duration=${D},format=yuv420p[g0]`);
  let last = "g0";
  let n = 0;
  const add = (filter: string) => {
    const label = `v${(n += 1)}`;
    filters.push(`[${last}]${filter}[${label}]`);
    last = label;
  };
  const text = (content: string, opts: { size: number; color: string; x: string; y: string; weight?: "Bold" | "Regular"; enable?: string; alpha?: string; spacing?: number }) => {
    const file = textFile(`t${(n += 1)}.txt`, content);
    const parts = [`fontfile='${opts.weight === "Regular" ? regular : bold}'`, `textfile='${file}'`, `fontsize=${opts.size}`, `fontcolor=${opts.color}`, `x='${opts.x}'`, `y='${opts.y}'`, `line_spacing=${opts.spacing ?? 6}`];
    if (opts.enable) parts.push(`enable='${opts.enable}'`);
    if (opts.alpha) parts.push(`alpha='${opts.alpha}'`);
    add(`drawtext=${parts.join(":")}`);
  };

  // Decoration, brand chip and progress bar.
  add(`drawbox=x=${Math.round(W * 0.42)}:y=${reel ? 420 : 160}:w=${Math.round(W * 0.62)}:h=${Math.round(W * 0.62)}:color=${hex(colors.accent)}@0.18:t=10`);
  add(`drawbox=x=${pad}:y=${reel ? 120 : 64}:w=${Math.min(W - 2 * pad, 80 + spec.brand.length * 21 + 40)}:h=96:color=white@0.14:t=fill`);
  add(`drawbox=x=${pad + 12}:y=${(reel ? 120 : 64) + 12}:w=72:h=72:color=${hex(colors.accent)}:t=fill`);
  text(spec.brand.slice(0, 1).toUpperCase(), { size: 40, color: hex(colors.background), x: `${pad + 12}+(72-text_w)/2`, y: `${(reel ? 120 : 64) + 12}+(72-text_h)/2` });
  text(spec.brand, { size: 38, color: hex(colors.text), x: `${pad + 100}`, y: `${(reel ? 120 : 64) + 28}` });
  // No progress bar here: drawbox evaluates its size once, not per frame. HyperFrames draws the animated bar.
  void bar;

  const top = reel ? 380 : 330;
  for (const section of sections) {
    const { start: s, end: e } = section;
    const enable = `between(t,${s},${e})`;
    const enter = section.kind === "hook" ? "1" : `min(1,(t-${s})/0.4)`;
    const exit = section.kind === "cta" ? "1" : `min(1,(${e}-t)/0.25)`;
    const alpha = `${enter}*${exit}`;
    const slide = section.kind === "hook" ? "0" : `40*(1-min(1,(t-${s})/0.4))`;
    if (section.kind === "hook") {
      const size = spec.hook.length <= 24 ? (reel ? 156 : 124) : spec.hook.length <= 40 ? (reel ? 128 : 104) : reel ? 108 : 88;
      const lines = wrapLines(section.heading, Math.floor((W - 2 * pad) / (size * 0.52)), 5);
      text(lines.join("\n"), { size, color: hex(colors.text), x: `${pad}`, y: `${top}+${slide}`, enable, alpha, spacing: Math.round(size * 0.04) });
      const ruleY = top + lines.length * Math.round(size * 1.16) + 30;
      add(`drawbox=x=${pad}:y=${ruleY}:w=220:h=14:color=${hex(colors.accent)}:t=fill:enable='${enable}'`);
      if (section.body) {
        const sub = wrapLines(section.body, Math.floor((W - 2 * pad) / ((reel ? 54 : 44) * 0.5)), 3);
        text(sub.join("\n"), { size: reel ? 54 : 44, color: hex(colors.text), x: `${pad}`, y: `${ruleY + 50}`, weight: "Regular", enable, alpha });
      }
    } else if (section.kind === "scene") {
      const size = section.heading.length <= 18 ? (reel ? 124 : 104) : section.heading.length <= 32 ? (reel ? 100 : 86) : reel ? 84 : 72;
      const lines = wrapLines(section.heading, Math.floor((W - 2 * pad) / (size * 0.52)), 4);
      text(`${String(section.index).padStart(2, "0")} / ${String(spec.scenes.length).padStart(2, "0")}`, { size: 48, color: hex(colors.accent), x: `${pad}`, y: `${top - 90}+${slide}`, enable, alpha });
      text(lines.join("\n"), { size, color: hex(colors.text), x: `${pad}`, y: `${top}+${slide}`, enable, alpha, spacing: Math.round(size * 0.04) });
      if (section.body) {
        const body = wrapLines(section.body, Math.floor((W - 2 * pad) / ((reel ? 54 : 44) * 0.5)), 3);
        text(body.join("\n"), { size: reel ? 54 : 44, color: hex(colors.text), x: `${pad}`, y: `${top + lines.length * Math.round(size * 1.16) + 40}+${slide}`, weight: "Regular", enable, alpha });
      }
    } else {
      const size = reel ? 100 : 86;
      const lines = wrapLines(section.heading, Math.floor((W - 2 * pad) / (size * 0.52)), 3);
      text(lines.join("\n"), { size, color: hex(colors.text), x: `${pad}`, y: `${top}+${slide}`, enable, alpha, spacing: Math.round(size * 0.04) });
      const by = top + lines.length * Math.round(size * 1.16) + 50;
      const label = `${spec.cta}  →`;
      const bw = Math.min(W - 2 * pad, Math.round(label.length * (reel ? 34 : 29)) + 110);
      add(`drawbox=x=${pad}:y=${by}:w=${bw}:h=${reel ? 130 : 112}:color=${hex(colors.accent)}:t=fill:enable='${enable}'`);
      text(label, { size: reel ? 62 : 52, color: hex(colors.background), x: `${pad}+(${bw}-text_w)/2`, y: `${by}+(${reel ? 130 : 112}-text_h)/2`, enable });
      if (section.body) text(section.body, { size: reel ? 46 : 40, color: hex(colors.text), x: `${pad}`, y: `${by + (reel ? 130 : 112) + 40}`, enable });
    }
  }
  filters.push(`[${last}]format=yuv420p[out]`);
  return filters.join(";\n");
}

/** Render the silent base video with ffmpeg only. */
export async function renderFfmpegBase(spec: CreativeSpec, dir: string, outPath: string) {
  const script = buildFilterScript(spec, (name, content) => {
    const file = path.join(dir, name);
    // sync write is fine: tiny files, and the filter script needs the path now
    writeFileSync(file, plainText(content));
    return file;
  });
  const scriptPath = path.join(dir, "graph.txt");
  await writeFile(scriptPath, script);
  await run(ffmpegBin(), ["-hide_banner", "-loglevel", "error", "-y", "-filter_complex_script", scriptPath, "-map", "[out]", "-t", String(spec.durationSec), "-r", String(spec.fps), "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", outPath], {
    maxBuffer: 16 * 1024 * 1024,
    timeout: 5 * 60_000,
  });
  return outPath;
}
