/**
 * Procedural, royalty-free background music made only with ffmpeg (no samples, no downloads).
 * Kick + off-beat hat + off-beat bass + pentatonic arpeggio, 120-140 BPM, arp and bass ducked under the kick,
 * fade in/out, loudness normalised to -14 LUFS.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { seeded } from "@/lib/creative/spec";

const run = promisify(execFile);

export const TARGET_LUFS = -14;

export function ffmpegBin() {
  return process.env.FFMPEG_PATH || "ffmpeg";
}

/** Beat start times in seconds. */
export function beatTimes(bpm: number, durationSec: number) {
  const step = 60 / bpm;
  const out: number[] = [];
  for (let t = 0; t < durationSec - 1e-9; t += step) out.push(Math.round(t * 1e6) / 1e6);
  return out;
}

const PENTATONIC = [0, 3, 5, 7, 10];

/** Root note (Hz) and a note-walk step, both chosen from the seed. */
export function musicPlan(seed: number) {
  const rand = seeded(seed ^ 0xa11ce);
  const roots = [55, 61.74, 65.41, 73.42, 82.41]; // A1, B1, C2, D2, E2
  return { root: roots[Math.floor(rand() * roots.length)], walk: 1 + Math.floor(rand() * 3) * 2 }; // 1, 3 or 5: all coprime with 5 steps
}

function degreeExpr(indexExpr: string, walk: number) {
  const d = `mod(${indexExpr}*${walk}\\,5)`;
  return `if(eq(${d}\\,0)\\,${PENTATONIC[0]}\\,if(eq(${d}\\,1)\\,${PENTATONIC[1]}\\,if(eq(${d}\\,2)\\,${PENTATONIC[2]}\\,if(eq(${d}\\,3)\\,${PENTATONIC[3]}\\,${PENTATONIC[4]}))))`;
}

/** The ffmpeg filter graph for a track. Exported so tests can check it without running ffmpeg. */
export function musicFilterGraph(input: { durationSec: number; bpm: number; seed: number }) {
  const { durationSec, bpm, seed } = input;
  const p = (60 / bpm).toFixed(6);
  const { root, walk } = musicPlan(seed);
  const D = durationSec.toFixed(3);
  const common = `d=${D}:s=44100`;
  const kick = `aevalsrc=exprs='0.9*sin(2*PI*(45*mod(t\\,${p})+(110/30)*(1-exp(-30*mod(t\\,${p})))))*exp(-mod(t\\,${p})*9)':${common}`;
  const hatT = `mod(t+${p}/2\\,${p})`;
  const hat = `aevalsrc=exprs='(random(0)*2-1)*exp(-${hatT}*70)*0.32':${common},highpass=f=7000`;
  const eighth = `(${p}/2)`;
  const bassIdx = `floor(t/${p})`;
  const bassSemi = degreeExpr(bassIdx, walk);
  const bassT = `mod(t+${p}/2\\,${p})`;
  const bass = `aevalsrc=exprs='0.55*sin(2*PI*${root.toFixed(2)}*pow(2\\,(${bassSemi})/12)*t)*exp(-${bassT}*5)*between(${bassT}\\,0\\,${p}/2)':${common}`;
  const arpIdx = `floor(t/(${eighth}/2))`;
  const arpSemi = degreeExpr(arpIdx, walk);
  const arpT = `mod(t\\,${eighth}/2)`;
  const arpF = `${(root * 4).toFixed(2)}*pow(2\\,(${arpSemi})/12)`;
  const arp = `aevalsrc=exprs='0.22*(sin(2*PI*${arpF}*t)+0.35*sin(4*PI*${arpF}*t))*exp(-${arpT}*13)':${common}`;
  const fadeOutStart = Math.max(0, durationSec - 1.5).toFixed(3);
  return [
    `${kick},asplit=2[kick][kicksc]`,
    `${hat}[hat]`,
    `${bass}[bass]`,
    `${arp}[arp]`,
    `[bass][arp]amix=inputs=2:normalize=0[mel]`,
    `[mel][kicksc]sidechaincompress=threshold=0.03:ratio=10:attack=3:release=140[duck]`,
    `[kick][hat][duck]amix=inputs=3:normalize=0,alimiter=limit=0.95,afade=t=in:d=0.8,afade=t=out:st=${fadeOutStart}:d=1.5,aformat=sample_fmts=fltp:channel_layouts=stereo[mix]`,
  ];
}

async function ff(args: string[]) {
  const { stderr } = await run(ffmpegBin(), ["-hide_banner", "-nostats", "-y", ...args], { maxBuffer: 32 * 1024 * 1024, timeout: 120_000 });
  return stderr;
}

type LoudnormStats = { input_i: string; input_tp: string; input_lra: string; input_thresh: string; target_offset: string };

async function loudnormStats(path: string): Promise<LoudnormStats> {
  const { stderr } = await run(ffmpegBin(), ["-hide_banner", "-nostats", "-i", path, "-af", `loudnorm=I=${TARGET_LUFS}:TP=-1.5:LRA=11:print_format=json`, "-f", "null", "-"], { maxBuffer: 32 * 1024 * 1024, timeout: 120_000 });
  const match = /\{[\s\S]*"target_offset"[\s\S]*?\}/.exec(stderr);
  if (!match) throw new Error("Could not measure loudness.");
  return JSON.parse(match[0]) as LoudnormStats;
}

/** Measured integrated loudness (LUFS, EBU R128) of a media file's audio. */
export async function measureLufs(path: string) {
  const { stderr } = await run(ffmpegBin(), ["-hide_banner", "-nostats", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"], { maxBuffer: 64 * 1024 * 1024, timeout: 120_000 });
  const summary = stderr.slice(stderr.lastIndexOf("Summary:"));
  const match = /I:\s+(-?[\d.]+)\s+LUFS/.exec(summary);
  if (!match) throw new Error("Could not measure loudness.");
  return Number(match[1]);
}

/** Write a WAV track of exactly durationSec at -14 LUFS (two-pass loudnorm). */
export async function synthesizeMusic(input: { durationSec: number; bpm: number; seed: number; outPath: string; rawPath?: string }) {
  const raw = input.rawPath ?? `${input.outPath}.raw.wav`;
  const graph = musicFilterGraph(input).join(";");
  await ff(["-filter_complex", graph, "-map", "[mix]", "-t", input.durationSec.toFixed(3), "-ar", "44100", "-ac", "2", raw]);
  return normaliseLoudness({ rawPath: raw, durationSec: input.durationSec, outPath: input.outPath });
}

/** Bring a WAV to -14 LUFS with safe peaks (two-pass loudnorm, then a gain trim). */
export async function normaliseLoudness(input: { rawPath: string; durationSec: number; outPath: string }) {
  const raw = input.rawPath;
  const stats = await loudnormStats(raw);
  const filter = `loudnorm=I=${TARGET_LUFS}:TP=-1.5:LRA=11:measured_I=${stats.input_i}:measured_TP=${stats.input_tp}:measured_LRA=${stats.input_lra}:measured_thresh=${stats.input_thresh}:offset=${stats.target_offset}:linear=true:print_format=summary,alimiter=limit=0.84`;
  const first = `${input.outPath}.pass1.wav`;
  await ff(["-i", raw, "-af", filter, "-ar", "44100", "-ac", "2", "-t", input.durationSec.toFixed(3), first]);
  // loudnorm is only approximate on short clips: trim the remaining error with a plain gain, then cap peaks.
  const gain = TARGET_LUFS - (await measureLufs(first));
  await ff(["-i", first, "-af", `volume=${gain.toFixed(2)}dB,alimiter=limit=0.84:level=disabled`, "-ar", "44100", "-ac", "2", input.outPath]);
  return input.outPath;
}

/** Mux a music track into a silent video, trimmed to the video length. */
export async function muxAudio(input: { videoPath: string; audioPath: string; outPath: string }) {
  await ff(["-i", input.videoPath, "-i", input.audioPath, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-ar", "44100", "-ac", "2", "-shortest", "-movflags", "+faststart", input.outPath]);
  return input.outPath;
}
