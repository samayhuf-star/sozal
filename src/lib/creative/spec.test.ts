import assert from "node:assert/strict";
import test from "node:test";

import { BPM_RANGE, REEL_LIMITS, GIF_LIMITS, bpmForSeed, buildCreativeSpec, clip, escapeHtml, sceneTimings, wrapLines } from "./spec";

const base = { brand: "Klenzer Storage Cleaner", hook: "Free 4 GB of phone storage in 10 seconds", cta: "Get it on the App Store", scenes: [{ heading: "Scan", body: "Finds duplicates" }, { heading: "Tap", body: "Clear them" }, { heading: "Enjoy", body: "More space" }, { heading: "Repeat" }, { heading: "Extra" }] };

test("reel: 1080x1920, 12-18 s and always under 20 s", () => {
  for (const durationSec of [undefined, 1, 12, 15, 18, 40, 1000]) {
    const spec = buildCreativeSpec({ ...base, format: "REEL", durationSec });
    assert.equal(spec.width, 1080);
    assert.equal(spec.height, 1920);
    assert.ok(spec.durationSec >= 12 && spec.durationSec <= 18, String(spec.durationSec));
    assert.ok(spec.durationSec < REEL_LIMITS.hardMaxSec);
  }
  assert.equal(buildCreativeSpec({ ...base, format: "REEL" }).durationSec, 15);
});

test("gif: 1080x1080, 6-10 s loop", () => {
  for (const durationSec of [undefined, 0, 6, 8, 10, 99]) {
    const spec = buildCreativeSpec({ ...base, format: "GIF", durationSec });
    assert.equal(spec.height, 1080);
    assert.ok(spec.durationSec >= GIF_LIMITS.minSec && spec.durationSec <= GIF_LIMITS.maxSec);
  }
});

test("scene counts are clamped for each format", () => {
  assert.equal(buildCreativeSpec({ ...base, format: "GIF" }).scenes.length, 3);
  assert.equal(buildCreativeSpec({ ...base, format: "REEL" }).scenes.length, 4);
  assert.equal(buildCreativeSpec({ ...base, format: "REEL", scenes: [] }).scenes.length, 3, "padded to the minimum");
});

test("bpm is 120-140 for every seed and stable per seed", () => {
  for (let seed = 0; seed < 300; seed += 1) {
    const bpm = bpmForSeed(seed);
    assert.ok(bpm >= BPM_RANGE.min && bpm <= BPM_RANGE.max);
    assert.equal(bpm, bpmForSeed(seed));
  }
  assert.equal(new Set(Array.from({ length: 300 }, (_, i) => bpmForSeed(i))).size > 10, true);
});

test("timings tile the whole duration with the hook first and the CTA last", () => {
  for (const format of ["GIF", "REEL"] as const) {
    for (const durationSec of [undefined, 6, 10, 12, 18]) {
      const spec = buildCreativeSpec({ ...base, format, durationSec });
      const timings = sceneTimings(spec);
      assert.equal(timings[0].kind, "hook");
      assert.equal(timings[0].start, 0);
      assert.equal(timings[timings.length - 1].kind, "cta");
      assert.equal(timings[timings.length - 1].end, spec.durationSec);
      for (let i = 1; i < timings.length; i += 1) assert.equal(timings[i].start, timings[i - 1].end, `${format} ${durationSec} gap at ${i}`);
      assert.ok(timings.every((section) => section.end > section.start));
    }
  }
});

test("long text is cut at word boundaries and colours are validated", () => {
  const spec = buildCreativeSpec({ ...base, format: "REEL", hook: "word ".repeat(40), colors: { accent: "javascript:alert(1)", background: "#112233" } });
  assert.ok(spec.hook.length <= 60 && spec.hook.endsWith("…"));
  assert.equal(spec.colors.accent, "#ffcf3f");
  assert.equal(spec.colors.background, "#112233");
  assert.equal(clip("short", 10), "short");
});

test("escaping and wrapping", () => {
  assert.equal(escapeHtml(`<script>"a" 'b' \`c\` & </script>`), "&lt;script&gt;&quot;a&quot; &#39;b&#39; &#96;c&#96; &amp; &lt;/script&gt;");
  assert.deepEqual(wrapLines("one two three four five six", 9), ["one two", "three", "four five", "six"]);
  assert.equal(wrapLines("a b c d e f g h i j k l m n o p", 3, 2).length, 2);
});
