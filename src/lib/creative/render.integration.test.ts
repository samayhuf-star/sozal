import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { renderCreative } from "./render";
import { buildCreativeSpec } from "./spec";

const skip = process.env.CREATIVE_INTEGRATION === "1" ? false : "set CREATIVE_INTEGRATION=1 to render with ffmpeg";

function probe(file: string) {
  return JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height:format=duration", "-of", "json", file]).toString());
}

test("ffmpeg engine renders a Reel and a GIF within limits", { skip }, async () => {
  const base = { brand: "Klenzer", hook: "Free 4 GB of phone storage", cta: "Get the app", scenes: [{ heading: "Scan" }, { heading: "Tap" }, { heading: "Done" }] };
  const dir = mkdtempSync(path.join(tmpdir(), "creative-it-"));
  const reel = await renderCreative(buildCreativeSpec({ ...base, format: "REEL" }), { preferEngine: "ffmpeg" });
  writeFileSync(path.join(dir, "r.mp4"), reel.mp4!);
  const info = probe(path.join(dir, "r.mp4"));
  const video = info.streams.find((s: { codec_type: string }) => s.codec_type === "video");
  assert.deepEqual([video.width, video.height, video.codec_name], [1080, 1920, "h264"]);
  assert.ok(info.streams.some((s: { codec_name: string }) => s.codec_name === "aac"));
  assert.ok(Number(info.format.duration) >= 12 && Number(info.format.duration) < 20);
  const gif = await renderCreative(buildCreativeSpec({ ...base, format: "GIF" }), { preferEngine: "ffmpeg" });
  assert.ok(gif.gif!.length <= 8 * 1024 * 1024);
});
