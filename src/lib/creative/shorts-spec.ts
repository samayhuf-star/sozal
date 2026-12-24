/**
 * Shorts: fast, beat-cut vertical motion graphics under 25 seconds (pure, unit tested).
 * Every cut lands on a beat, so the picture (shorts-composition.ts) and the sound (shorts-audio.ts)
 * are both driven by the same frame-exact timeline.
 */
import { clip, seeded, type CreativeColors } from "@/lib/creative/spec";

export const SHORT_VISUALS = ["app", "counter", "versus", "checklist", "swipe", "meter", "chat"] as const;
export type ShortVisual = (typeof SHORT_VISUALS)[number];

/** Fractions (0 to 1) of the whole screenshot. */
export type Box = { x: number; y: number; w: number; h: number };
export type AppShot = { src: string; width: number; height: number; screen: Box; elements: { label: string; box: Box }[] };
/** Real screens of the product: a phone app's store screenshots, or a website opened at phone size. */
export type ShortApp = { icon?: string | null; shots: AppShot[] };

export const APP_EFFECTS = ["tap", "lift", "scan", "fan"] as const;
export type AppEffect = (typeof APP_EFFECTS)[number];
export type AppMove = { effect: AppEffect; shot: number; to: number; element: Box | null };

export type SceneInput = { heading?: unknown; visual?: unknown; items?: unknown; effect?: unknown; screen?: unknown; to?: unknown; element?: unknown };
export type ShortScene = { heading: string; visual: ShortVisual; items: string[]; app?: AppMove };

export type ShortSpec = {
  width: 1080;
  height: 1920;
  fps: 30;
  /** Frames per beat: 12 is 150 BPM, 11 is about 164 BPM. */
  beatFrames: 11 | 12;
  brand: string;
  hook: string;
  scenes: ShortScene[];
  cta: string;
  linkText?: string;
  colors: CreativeColors;
  accent2: string;
  logoDataUri?: string | null;
  app?: ShortApp | null;
  seed: number;
};

export const SHORT_MAX_SEC = 25;
const HOOK_BEATS = 5;
const SCENE_BEATS = 7;
const CTA_BEATS = 8;
export const SHORT_SCENES = { min: 3, max: 5 } as const;

const SECOND_ACCENTS = ["#FF3D81", "#6C4DFF", "#00B8A9", "#FF6B2C", "#2D7DFF", "#FFC93C"];
const HEX = /^#[0-9a-fA-F]{6}$/;

function rgb(hex: string) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

function distance(a: string, b: string) {
  const [x, y] = [rgb(a), rgb(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

/** Black or white, whichever reads better on the colour. */
export function inkOn(hex: string) {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? "#0B0B14" : "#FFFFFF";
}

const VISUAL_ITEMS: Record<ShortVisual, [number, number]> = { app: [0, 1], counter: [1, 2], versus: [2, 2], checklist: [2, 4], swipe: [3, 4], meter: [2, 2], chat: [2, 3] };

/** Make a scene drawable: a visual without the items it needs becomes one that fits what was given. */
export function cleanScene(input: SceneInput, app?: ShortApp | null, index = 0): ShortScene | null {
  const heading = clip(String(input.heading ?? ""), 34);
  if (!heading) return null;
  const items = (Array.isArray(input.items) ? input.items : []).map((item) => clip(String(item ?? ""), 30)).filter(Boolean).slice(0, 4);
  if (input.visual === "app" && app?.shots.length) return { heading, visual: "app", items: items.slice(0, 1), app: appMove(input, app, index) };
  let visual = SHORT_VISUALS.includes(input.visual as ShortVisual) ? (input.visual as ShortVisual) : "checklist";
  if (visual === "app") visual = "checklist";
  if (visual === "counter" && !/\d/.test(items[0] ?? "")) visual = "checklist";
  if (items.length < VISUAL_ITEMS[visual][0]) visual = items.length >= 2 ? "checklist" : "swipe";
  if (items.length < VISUAL_ITEMS[visual][0]) {
    const words = heading.split(" ");
    while (items.length < VISUAL_ITEMS[visual][0]) items.push(words[items.length % words.length]);
  }
  return { heading, visual, items: items.slice(0, VISUAL_ITEMS[visual][1]) };
}

/** Point the scene at a real screen and a real part of it. Anything the script got wrong falls back to a move that works. */
function appMove(input: SceneInput, app: ShortApp, index: number): AppMove {
  const valid = (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= 0 && value < app.shots.length;
  const shot = valid(input.screen) ? (input.screen as number) : index % app.shots.length;
  const to = valid(input.to) && input.to !== shot ? (input.to as number) : (shot + 1) % app.shots.length;
  const label = String(input.element ?? "").trim().toLowerCase();
  const { elements, screen } = app.shots[shot];
  // The very top and bottom of the screen sit under the headline or off the frame, so the camera cannot use them.
  const reachable = elements.filter(({ box }) => {
    const middle = (box.y + box.h / 2 - screen.y) / screen.h;
    return middle > 0.12 && middle < 0.82;
  });
  const element = (reachable.find((item) => item.label.toLowerCase() === label) ?? reachable[0])?.box ?? null;
  let effect = APP_EFFECTS.includes(input.effect as AppEffect) ? (input.effect as AppEffect) : APP_EFFECTS[index % APP_EFFECTS.length];
  if (effect === "fan" && app.shots.length < 3) effect = "scan";
  if ((effect === "tap" || effect === "lift") && !element) effect = "scan";
  // Lifting out nearly the whole screen shows nothing new.
  if (effect === "lift" && element && element.h > screen.h * 0.5) effect = "tap";
  return { effect, shot, to, element };
}

export function buildShortSpec(input: {
  brand: string;
  hook: string;
  scenes: SceneInput[];
  cta?: string;
  linkText?: string;
  colors: CreativeColors;
  logoDataUri?: string | null;
  app?: ShortApp | null;
  seed: number;
}): ShortSpec {
  const scenes = input.scenes.map((scene, index) => cleanScene(scene, input.app, index)).filter((scene): scene is ShortScene => Boolean(scene)).slice(0, SHORT_SCENES.max);
  if (scenes.length < SHORT_SCENES.min) throw new Error("A Short needs at least three scenes.");
  const rand = seeded(input.seed ^ 0x5b0e7);
  const accent = HEX.test(input.colors.accent) ? input.colors.accent : "#F97316";
  const others = SECOND_ACCENTS.filter((color) => distance(color, accent) > 140);
  return {
    width: 1080,
    height: 1920,
    fps: 30,
    beatFrames: rand() < 0.5 ? 12 : 11,
    brand: clip(input.brand, 28) || "Your brand",
    hook: clip(input.hook, 44) || input.brand,
    scenes,
    cta: clip(input.cta || "Try it now", 24),
    linkText: input.linkText ? clip(input.linkText.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""), 40) : undefined,
    colors: { background: HEX.test(input.colors.background) ? input.colors.background : "#0B0B14", accent, text: "#FFFFFF" },
    accent2: others[Math.floor(rand() * others.length)] ?? "#6C4DFF",
    logoDataUri: input.app?.icon ?? input.logoDataUri ?? null,
    app: input.app?.shots.length ? input.app : null,
    seed: input.seed >>> 0,
  };
}

export type ShortSection = { kind: "hook" | "scene" | "cta"; index: number; start: number; end: number };

/** Cut times in seconds. Whole frames, whole beats, no gaps. */
export function shortTimeline(spec: Pick<ShortSpec, "scenes" | "beatFrames" | "fps">) {
  const beat = spec.beatFrames / spec.fps;
  const lengths = [HOOK_BEATS, ...spec.scenes.map(() => SCENE_BEATS), CTA_BEATS];
  let at = 0;
  const sections: ShortSection[] = lengths.map((beats, index) => {
    const start = at;
    at += beats;
    return { kind: index === 0 ? "hook" : index === lengths.length - 1 ? "cta" : "scene", index, start: start * beat, end: at * beat };
  });
  return { beat, beats: at, durationSec: at * beat, sections };
}

/** Stack a line of text into short rows so each row can fill the width of the screen. */
export function stackRows(text: string, maxRows: number) {
  const words = text.split(/\s+/).filter(Boolean);
  const longest = Math.max(...words.map((word) => word.length));
  for (let width = Math.max(4, longest); ; width += 1) {
    const rows: string[] = [];
    for (const word of words) {
      const last = rows[rows.length - 1];
      if (last && `${last} ${word}`.length <= width) rows[rows.length - 1] = `${last} ${word}`;
      else rows.push(word);
    }
    if (rows.length <= maxRows) return rows;
  }
}
