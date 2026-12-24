/**
 * Sound for Shorts, synthesised sample by sample (no downloads, nothing to license): four-on-the-floor kick,
 * claps, 16th hats, a pumping saw bass and a plucked lead, plus a boom on frame 0 and a riser and whoosh into every cut.
 */
import { seeded } from "@/lib/creative/spec";
import { shortTimeline, type ShortSpec } from "@/lib/creative/shorts-spec";

const RATE = 44100;
const MINOR = [0, 3, 5, 7, 10, 12, 15];
const PROGRESSIONS = [
  [0, 0, -4, -2],
  [0, 3, -4, -2],
  [0, -5, -4, 3],
];

/** 16-bit stereo WAV. */
export function shortSoundtrack(spec: ShortSpec): Buffer {
  const { beat, beats, durationSec, sections } = shortTimeline(spec);
  const total = Math.round(durationSec * RATE);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  const rand = seeded(spec.seed ^ 0xbea7);
  const noise = () => rand() * 2 - 1;
  const add = (at: number, length: number, gain: number, pan: number, sample: (t: number) => number) => {
    const from = Math.round(at * RATE);
    const count = Math.min(Math.round(length * RATE), total - from);
    for (let i = Math.max(0, -from); i < count; i += 1) {
      const value = sample(i / RATE) * gain;
      left[from + i] += value * (1 - Math.max(0, pan));
      right[from + i] += value * (1 + Math.min(0, pan));
    }
  };
  const root = [49, 51.91, 55, 58.27][Math.floor(rand() * 4)];
  const chords = PROGRESSIONS[Math.floor(rand() * PROGRESSIONS.length)];
  const pattern = Array.from({ length: 8 }, () => MINOR[Math.floor(rand() * MINOR.length)]);
  const note = (semi: number) => root * 2 ** (semi / 12);

  // Tonal parts first, then ducked under the kick, then drums on top.
  for (let b = 0; b < beats; b += 1) {
    const chord = chords[Math.floor(b / 4) % 4];
    for (let e = 0; e < 4; e += 1) {
      const at = (b + e / 4) * beat;
      const f = note(chord);
      let low = 0;
      if (e !== 0) add(at, beat / 4, 0.3, 0, (t) => {
        const saw = 2 * ((f * t) % 1) - 1 + (2 * ((f * 1.007 * t) % 1) - 1);
        low += (saw - low) * (0.05 + 0.2 * Math.exp(-t * 26));
        return low * Math.min(1, (beat / 4 - t) * 200);
      });
      const lead = note(chord + 24 + pattern[(b * 4 + e) % 8]);
      if ((b * 4 + e) % 3 !== 2) add(at, 0.24, 0.13, e % 2 ? 0.45 : -0.45, (t) => (Math.sin(2 * Math.PI * lead * t) + 0.5 * Math.sin(4 * Math.PI * lead * t + 2 * Math.exp(-t * 20))) * Math.exp(-t * 15));
    }
  }
  for (let i = 0; i < total; i += 1) {
    const duck = 1 - 0.75 * Math.exp(-(((i / RATE) % beat) * 11));
    left[i] *= duck;
    right[i] *= duck;
  }
  for (let b = 0; b < beats; b += 1) {
    const at = b * beat;
    add(at, 0.28, 0.85, 0, (t) => Math.sin(2 * Math.PI * (46 * t + 4.2 * (1 - Math.exp(-t * 32)))) * Math.exp(-t * 11));
    if (b % 2) add(at, 0.18, 0.34, 0.1, (t) => noise() * (Math.exp(-t * 26) + 0.6 * Math.exp(-Math.abs(t - 0.012) * 300)));
    let last = 0;
    for (let e = 0; e < 4; e += 1) add(at + (e * beat) / 4, 0.05, e === 2 ? 0.2 : 0.09, 0.3, (t) => {
      const n = noise();
      const high = n - last;
      last = n;
      return high * Math.exp(-t * (e === 2 ? 45 : 90));
    });
  }
  const boom = (at: number, gain: number) => {
    add(at, 1.1, gain, 0, (t) => Math.sin(2 * Math.PI * (34 * t + 6 * (1 - Math.exp(-t * 14)))) * Math.exp(-t * 3.6));
    add(at, 0.35, gain * 0.5, 0, (t) => noise() * Math.exp(-t * 14));
  };
  boom(0, 0.95);
  for (const section of sections.slice(1)) {
    const cut = section.start;
    let smooth = 0;
    add(cut - 0.34, 0.5, 0.75, section.index % 2 ? 0.35 : -0.35, (t) => {
      const near = Math.exp(-(((t - 0.34) / 0.11) ** 2));
      smooth += (noise() - smooth) * (0.05 + 0.45 * near);
      return smooth * near;
    });
    add(cut - beat, beat, 0.1, 0, (t) => Math.sin(2 * Math.PI * (300 * t + 900 * t * t)) * (t / beat) ** 2);
    boom(cut, section.kind === "cta" ? 0.9 : 0.5);
  }

  const out = Buffer.alloc(44 + total * 4);
  out.write("RIFF", 0);
  out.writeUInt32LE(36 + total * 4, 4);
  out.write("WAVEfmt ", 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(2, 22);
  out.writeUInt32LE(RATE, 24);
  out.writeUInt32LE(RATE * 4, 28);
  out.writeUInt16LE(4, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36);
  out.writeUInt32LE(total * 4, 40);
  for (let i = 0; i < total; i += 1) {
    const tail = Math.min(1, (total - i) / (RATE * 0.25));
    out.writeInt16LE(Math.round(Math.tanh(left[i] * 1.15) * tail * 30000), 44 + i * 4);
    out.writeInt16LE(Math.round(Math.tanh(right[i] * 1.15) * tail * 30000), 46 + i * 4);
  }
  return out;
}
