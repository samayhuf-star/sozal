import "server-only";

import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { ImageResponse } from "next/og";

import type { PlannedSlide } from "@/lib/autopilot/types";

const run = promisify(execFile);

export type Look = {
  brand: string;
  colors: { background: string; accent: string; text: string };
  logo?: string | null;
  /** Data URI of an AI background picture, when the batch uses one. */
  backdrop?: string | null;
};

let fontCache: { name: string; data: ArrayBuffer; weight: 400 | 700; style: "normal" }[] | null = null;

async function fonts() {
  if (fontCache) return fontCache;
  const dir = path.join(process.cwd(), "assets", "fonts");
  const [bold, regular] = await Promise.all([readFile(path.join(dir, "Outfit-Bold.ttf")), readFile(path.join(dir, "Outfit-Regular.ttf"))]);
  const asBuffer = (buffer: Buffer) => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
  fontCache = [
    { name: "Outfit", data: asBuffer(bold), weight: 700, style: "normal" },
    { name: "Outfit", data: asBuffer(regular), weight: 400, style: "normal" },
  ];
  return fontCache;
}

function headingSize(text: string, width: number, height: number, first: boolean) {
  const vertical = height > width * 1.5 ? 1.2 : 1;
  const base = Math.round((width >= 1080 ? (first ? 96 : 76) : first ? 72 : 60) * vertical);
  if (text.length > 60) return Math.round(base * 0.7);
  if (text.length > 40) return Math.round(base * 0.82);
  return base;
}

type SlideOptions = {
  width: number;
  height: number;
  index: number;
  total: number;
  /** 0..1, used for GIF frames that fade the words in. */
  reveal?: number;
  /** Draw only the words on a clear background, to lay over a video clip. */
  overlayOnly?: boolean;
  showCounter?: boolean;
};

function Slide({ slide, look, options }: { slide: PlannedSlide; look: Look; options: SlideOptions }) {
  const { width, height, index, total } = options;
  const first = index === 0;
  const last = index === total - 1 && total > 1;
  const reveal = options.reveal ?? 1;
  const pad = Math.round(width * 0.08);
  const backdrop = !options.overlayOnly && look.backdrop ? look.backdrop : null;
  const textColor = backdrop || options.overlayOnly ? "#ffffff" : look.colors.text;
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        position: "relative",
        background: options.overlayOnly ? "transparent" : look.colors.background,
        fontFamily: "Outfit",
        color: textColor,
      }}
    >
      {backdrop ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={backdrop} alt="" width={width} height={height} style={{ position: "absolute", top: 0, left: 0, width, height, objectFit: "cover" }} />
      ) : null}
      {backdrop || options.overlayOnly ? (
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width,
            height,
            background: first && !options.overlayOnly ? "linear-gradient(180deg, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.75) 100%)" : "rgba(0,0,0,0.55)",
          }}
        />
      ) : null}
      <div style={{ position: "absolute", top: 0, left: 0, width: Math.round(width * 0.02), height, background: look.colors.accent }} />
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width, height, padding: pad, position: "relative" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          {look.logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={look.logo} alt="" width={Math.round(width * 0.075)} height={Math.round(width * 0.075)} style={{ borderRadius: 999, objectFit: "cover" }} />
          ) : (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: Math.round(width * 0.075),
                height: Math.round(width * 0.075),
                borderRadius: 999,
                background: look.colors.accent,
                color: look.colors.background,
                fontSize: Math.round(width * 0.035),
                fontWeight: 700,
              }}
            >
              {look.brand.slice(0, 1).toUpperCase()}
            </div>
          )}
          <div style={{ display: "flex", fontSize: Math.round(width * 0.03), fontWeight: 700, opacity: 0.9 }}>{look.brand}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: Math.round(height * 0.025), opacity: reveal, transform: `translateY(${Math.round((1 - reveal) * 40)}px)` }}>
          <div style={{ display: "flex", width: Math.round(width * 0.14), height: 10, borderRadius: 999, background: look.colors.accent }} />
          <div style={{ display: "flex", fontSize: headingSize(slide.heading, width, height, first), fontWeight: 700, lineHeight: 1.05, letterSpacing: -1 }}>{slide.heading}</div>
          {slide.body ? (
            <div style={{ display: "flex", fontSize: Math.round(width * (width >= 1080 ? 0.04 : 0.045) * (height > width * 1.5 ? 1.2 : 1)), fontWeight: 400, lineHeight: 1.3, opacity: 0.88 }}>{slide.body}</div>
          ) : null}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: Math.round(width * 0.028), opacity: 0.8 }}>
          <div style={{ display: "flex" }}>{options.showCounter === false ? "" : `${index + 1} / ${total}`}</div>
          <div style={{ display: "flex", fontWeight: 700, color: look.colors.accent }}>{last ? "Save & share" : options.showCounter === false ? "" : "Swipe →"}</div>
        </div>
      </div>
    </div>
  );
}

export async function renderSlide(slide: PlannedSlide, look: Look, options: SlideOptions) {
  const response = new ImageResponse(<Slide slide={slide} look={look} options={options} />, {
    width: options.width,
    height: options.height,
    fonts: await fonts(),
  });
  return Buffer.from(await response.arrayBuffer());
}

/** Carousel: one 1080x1350 PNG per slide. */
export async function renderCarousel(slides: PlannedSlide[], look: Look) {
  const out: Buffer[] = [];
  for (const [index, slide] of slides.entries()) {
    out.push(await renderSlide(slide, look, { width: 1080, height: 1350, index, total: slides.length }));
  }
  return out;
}

async function ffmpeg(args: string[], cwd: string) {
  const bin = process.env.FFMPEG_PATH || "ffmpeg";
  try {
    await run(bin, ["-hide_banner", "-loglevel", "error", "-y", ...args], { cwd, maxBuffer: 16 * 1024 * 1024, timeout: 10 * 60_000 });
  } catch (error) {
    const err = error as NodeJS.ErrnoException & { stderr?: string };
    if (err.code === "ENOENT") throw new Error("ffmpeg is not installed on this server, so GIFs and videos cannot be made.");
    throw new Error(`ffmpeg failed: ${(err.stderr ?? err.message).slice(0, 300)}`);
  }
}

async function withTemp<T>(work: (dir: string) => Promise<T>) {
  const dir = await mkdtemp(path.join(tmpdir(), "sozal-autopilot-"));
  try {
    return await work(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * GIF: each frame fades its words in, then holds. Also returns the same loop as an MP4,
 * because Instagram, TikTok, YouTube, Threads and LinkedIn do not take GIF files.
 */
export async function renderGif(slides: PlannedSlide[], look: Look) {
  return withTemp(async (dir) => {
    const fps = 8;
    let frame = 0;
    for (const [index, slide] of slides.entries()) {
      const steps = [0.15, 0.45, 0.75, 1];
      const hold = 10;
      let full: Buffer | null = null;
      for (const reveal of steps) {
        const png = await renderSlide(slide, look, { width: 720, height: 720, index, total: slides.length, reveal, showCounter: false });
        if (reveal === 1) full = png;
        await writeFile(path.join(dir, `f${String(frame).padStart(4, "0")}.png`), png);
        frame += 1;
      }
      for (let h = 0; h < hold; h += 1) {
        await writeFile(path.join(dir, `f${String(frame).padStart(4, "0")}.png`), full!);
        frame += 1;
      }
    }
    await ffmpeg(
      ["-framerate", String(fps), "-i", "f%04d.png", "-vf", "split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4", "-loop", "0", "out.gif"],
      dir,
    );
    await ffmpeg(
      ["-framerate", String(fps), "-i", "f%04d.png", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-shortest", "-vf", "fps=30,scale=1080:1080:flags=lanczos,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-c:a", "aac", "-movflags", "+faststart", "out.mp4"],
      dir,
    );
    return { gif: await readFile(path.join(dir, "out.gif")), mp4: await readFile(path.join(dir, "out.mp4")) };
  });
}

/**
 * Short video, 1080x1920: each scene is a slide with a slow zoom, joined with crossfades.
 * With a clip, the clip opens the video with scene one's words laid over it.
 */
export async function renderVideo(slides: PlannedSlide[], look: Look, clip?: Buffer | null) {
  return withTemp(async (dir) => {
    const sceneSeconds = 3;
    const fade = 0.4;
    const inputs: string[] = [];
    const filters: string[] = [];
    const durations: number[] = [];
    let start = 0;
    if (clip) {
      await writeFile(path.join(dir, "clip.mp4"), clip);
      const overlay = await renderSlide(slides[0], look, { width: 1080, height: 1920, index: 0, total: slides.length, overlayOnly: true, showCounter: false });
      await writeFile(path.join(dir, "overlay.png"), overlay);
      inputs.push("-i", "clip.mp4", "-i", "overlay.png");
      filters.push("[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,setsar=1,trim=duration=5,setpts=PTS-STARTPTS[clipv];[clipv][1:v]overlay=0:0,format=yuv420p[s0]");
      durations.push(5);
      start = 1;
    }
    for (let i = start; i < slides.length; i += 1) {
      const name = `scene${i}.png`;
      await writeFile(
        path.join(dir, name),
        await renderSlide(slides[i], look, { width: 1080, height: 1920, index: i, total: slides.length, showCounter: false }),
      );
      const inputIndex = inputs.filter((item) => item === "-i").length;
      inputs.push("-framerate", "30", "-loop", "1", "-t", String(sceneSeconds), "-i", name);
      filters.push(
        `[${inputIndex}:v]scale=1188:2112,zoompan=z='min(zoom+0.0007,1.1)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1080x1920:fps=30,trim=duration=${sceneSeconds},setpts=PTS-STARTPTS,format=yuv420p[s${filters.length}]`,
      );
      durations.push(sceneSeconds);
    }
    let last = "s0";
    let offset = durations[0];
    for (let i = 1; i < durations.length; i += 1) {
      const label = `x${i}`;
      filters.push(`[${last}][s${i}]xfade=transition=fade:duration=${fade}:offset=${(offset - fade).toFixed(2)}[${label}]`);
      last = label;
      offset += durations[i] - fade;
    }
    const audioIndex = inputs.filter((item) => item === "-i").length;
    await ffmpeg(
      [
        ...inputs,
        "-f", "lavfi", "-t", offset.toFixed(2), "-i", "anullsrc=r=44100:cl=stereo",
        "-filter_complex", filters.join(";"),
        "-map", `[${last}]`, "-map", `${audioIndex}:a`,
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-r", "30",
        "-c:a", "aac", "-shortest", "-movflags", "+faststart", "out.mp4",
      ],
      dir,
    );
    return readFile(path.join(dir, "out.mp4"));
  });
}
