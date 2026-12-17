/**
 * Creative spec: a JSON-serializable description of one motion-graphics post (pure, unit tested).
 * The same spec drives the HyperFrames composition (composition.ts) and the ffmpeg fallback (ffmpeg-engine.ts).
 */

export type CreativeFormat = "GIF" | "REEL";

export type CreativeColors = { background: string; accent: string; text: string };

export type CreativeSpec = {
  format: CreativeFormat;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  brand: string;
  tagline?: string;
  /** Scene one: the headline that is also the thumbnail. */
  hook: string;
  /** Content scenes between the hook and the call to action. */
  scenes: { heading: string; body?: string }[];
  cta: string;
  /** Shown on the end card, e.g. "apps.apple.com/…" or "samay.dev/course". */
  linkText?: string;
  colors: CreativeColors;
  logoDataUri?: string | null;
  seed: number;
  /** Add the procedural music track to MP4 outputs. */
  music: boolean;
  bpm: number;
};

export const GIF_LIMITS = { width: 1080, height: 1080, minSec: 6, maxSec: 10, targetSec: 8, maxBytes: 8 * 1024 * 1024, fps: 20, scenes: [2, 3] as const };
export const REEL_LIMITS = { width: 1080, height: 1920, minSec: 12, maxSec: 18, targetSec: 15, hardMaxSec: 20, fps: 30, scenes: [3, 4] as const };
export const BPM_RANGE = { min: 120, max: 140 };

export const DEFAULT_COLORS: CreativeColors = { background: "#0b1020", accent: "#ffcf3f", text: "#ffffff" };

const HEX = /^#[0-9a-fA-F]{6}$/;

function clean(text: string | undefined | null) {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

/** Cut at a word boundary, adding an ellipsis only when something was cut. */
export function clip(text: string, max: number) {
  const value = clean(text);
  if (value.length <= max) return value;
  const cut = value.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.5 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}

/** Small deterministic PRNG (mulberry32) so the same seed always makes the same visuals and music. */
export function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 120-140 BPM, a whole number chosen from the seed. */
export function bpmForSeed(seed: number) {
  return BPM_RANGE.min + Math.floor(seeded(seed ^ 0x9e3779b9)() * (BPM_RANGE.max - BPM_RANGE.min + 1));
}

export type CreativeInput = {
  format: CreativeFormat;
  brand: string;
  hook: string;
  scenes?: { heading?: string; body?: string }[];
  cta?: string;
  linkText?: string;
  tagline?: string;
  colors?: Partial<CreativeColors>;
  logoDataUri?: string | null;
  seed?: number;
  durationSec?: number;
  music?: boolean;
};

export function buildCreativeSpec(input: CreativeInput): CreativeSpec {
  const limits = input.format === "GIF" ? GIF_LIMITS : REEL_LIMITS;
  const [minScenes, maxScenes] = limits.scenes;
  const brand = clip(input.brand, 40) || "Your brand";
  const hook = clip(input.hook || input.brand, 60);
  const scenes = (input.scenes ?? [])
    .map((scene) => ({ heading: clip(scene.heading ?? "", 48), body: clip(scene.body ?? "", 90) }))
    .filter((scene) => scene.heading || scene.body)
    .slice(0, maxScenes);
  while (scenes.length < minScenes) scenes.push({ heading: scenes.length === 0 ? brand : clip(input.tagline ?? brand, 48), body: "" });
  const seed = (input.seed ?? hashSeed(`${brand}|${hook}`)) >>> 0;
  const durationSec = Math.min(limits.maxSec, Math.max(limits.minSec, input.durationSec ?? limits.targetSec));
  const colors = {
    background: HEX.test(input.colors?.background ?? "") ? input.colors!.background! : DEFAULT_COLORS.background,
    accent: HEX.test(input.colors?.accent ?? "") ? input.colors!.accent! : DEFAULT_COLORS.accent,
    text: HEX.test(input.colors?.text ?? "") ? input.colors!.text! : DEFAULT_COLORS.text,
  };
  return {
    format: input.format,
    width: limits.width,
    height: limits.height,
    fps: limits.fps,
    durationSec,
    brand,
    tagline: input.tagline ? clip(input.tagline, 60) : undefined,
    hook,
    scenes,
    cta: clip(input.cta || "Learn more", 40),
    linkText: input.linkText ? clip(input.linkText.replace(/^https?:\/\//, "").replace(/\/$/, ""), 40) : undefined,
    colors,
    logoDataUri: input.logoDataUri ?? null,
    seed,
    music: input.music ?? true,
    bpm: bpmForSeed(seed),
  };
}

export type SectionKind = "hook" | "scene" | "cta";
export type Section = { kind: SectionKind; index: number; start: number; end: number; heading: string; body?: string };

/**
 * The timeline: hook, then each scene, then the call to action. Sections tile the duration exactly
 * (no gaps, no overlap). Hook and CTA get a fixed share; the scenes split the rest evenly.
 */
export function sceneTimings(spec: CreativeSpec): Section[] {
  const hookLen = spec.format === "REEL" ? 2.8 : 2;
  const ctaLen = spec.format === "REEL" ? 2.6 : 1.8;
  const middle = Math.max(0, spec.durationSec - hookLen - ctaLen);
  const each = spec.scenes.length ? middle / spec.scenes.length : 0;
  const round = (value: number) => Math.round(value * 1000) / 1000;
  const sections: Section[] = [{ kind: "hook", index: 0, start: 0, end: hookLen, heading: spec.hook, body: spec.tagline }];
  spec.scenes.forEach((scene, i) => {
    sections.push({ kind: "scene", index: i + 1, start: round(hookLen + i * each), end: round(hookLen + (i + 1) * each), heading: scene.heading, body: scene.body });
  });
  const ctaStart = spec.scenes.length ? round(hookLen + middle) : hookLen;
  sections.push({ kind: "cta", index: sections.length, start: ctaStart, end: spec.durationSec, heading: spec.cta, body: spec.linkText });
  if (!spec.scenes.length) sections[0].end = hookLen;
  return sections;
}

export function escapeHtml(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;").replace(/`/g, "&#96;");
}

/** Plain text for a drawtext textfile: no control characters, normalized quotes. */
export function plainText(text: string) {
  return text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"');
}

/** Greedy word wrap for the ffmpeg engine (drawtext does not wrap). */
export function wrapLines(text: string, maxChars: number, maxLines = 5) {
  const lines: string[] = [];
  let line = "";
  for (const word of clean(text).split(" ")) {
    if (!word) continue;
    if (line && `${line} ${word}`.length > maxChars) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = `${kept[maxLines - 1].replace(/[\s,;:.-]+$/, "")}…`;
    return kept;
  }
  return lines;
}
