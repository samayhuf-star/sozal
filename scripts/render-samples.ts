/**
 * Render one sample GIF and one sample Reel and print an ffprobe report.
 * Usage: npx tsx scripts/render-samples.ts <outDir> [--engine hyperframes|ffmpeg]
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { measureLufs } from "../src/lib/creative/audio";
import { renderCreative, type RenderEngine } from "../src/lib/creative/render";
import { buildCreativeSpec } from "../src/lib/creative/spec";

const outDir = path.resolve(process.argv[2] ?? "samples");
const engineArg = process.argv.indexOf("--engine");
const preferEngine = engineArg > 0 ? (process.argv[engineArg + 1] as RenderEngine) : undefined;
mkdirSync(outDir, { recursive: true });

const base = {
  brand: "Klenzer Storage Cleaner",
  hook: "Free 4 GB of phone storage in 10 seconds",
  tagline: "Finds duplicate photos in seconds",
  cta: "Get it on the App Store",
  linkText: "apps.apple.com/app/klenzer",
  scenes: [
    { heading: "Scan your gallery", body: "Duplicate photos found in seconds" },
    { heading: "Tap clean", body: "One tap clears app cache" },
    { heading: "Keep what matters", body: "Your best shots stay safe" },
    { heading: "Repeat monthly", body: "Stay light all year" },
  ],
};

function probe(file: string) {
  const out = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height,duration,sample_rate,channels:format=duration,size", "-of", "json", file]).toString());
  return out as { streams: { codec_type: string; codec_name: string; width?: number; height?: number }[]; format: { duration: string; size: string } };
}

async function main() {
  const report: Record<string, unknown>[] = [];
  for (const format of ["GIF", "REEL"] as const) {
    const started = Date.now();
    const result = await renderCreative(buildCreativeSpec({ ...base, format }), { preferEngine });
    const seconds = Math.round((Date.now() - started) / 1000);
    const files: [string, Buffer | undefined][] =
      format === "GIF" ? [["sample.gif", result.gif], ["sample-gif-loop.mp4", result.mp4]] : [["sample-reel.mp4", result.mp4]];
    writeFileSync(path.join(outDir, `sample-${format.toLowerCase()}-thumb.png`), result.thumbnailPng);
    for (const [name, buffer] of files) {
      if (!buffer) continue;
      const file = path.join(outDir, name);
      writeFileSync(file, buffer);
      const info = probe(file);
      const video = info.streams.find((s) => s.codec_type === "video");
      const audio = info.streams.find((s) => s.codec_type === "audio");
      report.push({
        file: name,
        engine: result.engine,
        renderSeconds: seconds,
        durationSec: Number(Number(info.format.duration).toFixed(2)),
        sizeBytes: Number(info.format.size),
        width: video?.width,
        height: video?.height,
        videoCodec: video?.codec_name,
        hasAudio: Boolean(audio),
        audioCodec: audio?.codec_name ?? null,
        lufs: audio ? await measureLufs(file) : null,
        warnings: result.warnings,
      });
    }
  }
  console.log(JSON.stringify(report, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
