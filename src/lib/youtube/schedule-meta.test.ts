import assert from "node:assert/strict";
import { test } from "node:test";

import { formatDuration, parseCaption, parseFfmpegDuration, parseFfmpegResolution } from "./schedule-meta";

test("parseCaption reads episode headline, hashtags and full video link", () => {
  const caption = [
    "Measure your AI visibility once a month.",
    "",
    "Ask the AI tools your customers' top questions.",
    "",
    "Get the free checklist: https://samay.cloud/ai-seo",
    "",
    "Watch the full video: AI SEO in 2027: SEO vs GEO vs AIO vs AEO Explained | Ep 1 https://www.youtube.com/watch?v=fHIxC-IO9lE",
    "",
    "#seo #aiseo #geo #seo",
  ].join("\n");
  const parts = parseCaption(caption);
  assert.equal(parts.episode, "Measure your AI visibility once a month.");
  assert.deepEqual(parts.hashtags, ["seo", "aiseo", "geo"]);
  assert.deepEqual(parts.fullVideo, {
    title: "AI SEO in 2027: SEO vs GEO vs AIO vs AEO Explained | Ep 1",
    url: "https://www.youtube.com/watch?v=fHIxC-IO9lE",
    videoId: "fHIxC-IO9lE",
  });
});

test("parseCaption handles missing pieces without inventing them", () => {
  assert.deepEqual(parseCaption(""), { episode: null, hashtags: [], fullVideo: null });
  assert.deepEqual(parseCaption("#only #tags"), { episode: null, hashtags: ["only", "tags"], fullVideo: null });
});

test("ffmpeg output parsing", () => {
  const stderr = "  Duration: 00:00:20.30, start: 0.000000, bitrate: 8641 kb/s\n  Stream #0:0: Video: h264 (High), yuv420p, 1080x1920 [SAR 1:1 DAR 9:16], 30 fps";
  assert.equal(parseFfmpegDuration(stderr), 20.3);
  assert.equal(parseFfmpegResolution(stderr), "1080x1920");
  assert.equal(parseFfmpegDuration("no duration here"), null);
  assert.equal(parseFfmpegDuration("Duration: N/A, bitrate: N/A"), null);
});

test("formatDuration", () => {
  assert.equal(formatDuration(20.3), "0:20");
  assert.equal(formatDuration(22.6), "0:23");
  assert.equal(formatDuration(3723), "1:02:03");
  assert.equal(formatDuration(null), "—");
});
