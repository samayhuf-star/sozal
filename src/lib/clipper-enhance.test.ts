import assert from "node:assert/strict";
import test from "node:test";

import {
  buildAudioMixFilter, buildEnhanceArgs, buildHypergraphicsFilter, buildThumbnailArgs, createSerialQueue, detectFont,
  escapeDrawtext, escapeFilterValue, MUSIC_BPM, sanitizeText, thumbnailTime, withFallback, wrapHook,
} from "./clipper-enhance";

test("drawtext escaping neutralises filtergraph and expansion characters", () => {
  const out = escapeDrawtext("It's 50%: [a],b;c\\d\n");
  assert.equal(out, "It\u2019s 50\\%\\: \\[a\\]\\,b\\;c\\\\d");
  assert.equal(sanitizeText("a\u0000b \n c"), "a b c");
  assert.equal(escapeFilterValue("/a:b'c"), "/a\\:b\\'c");
});

test("wrapHook wraps to lines and truncates with an ellipsis", () => {
  assert.deepEqual(wrapHook("short hook", 30, 2), ["short hook"]);
  assert.deepEqual(wrapHook("one two three four", 9, 3), ["one two", "three", "four"]);
  const cut = wrapHook("alpha beta gamma delta epsilon zeta eta theta", 12, 2);
  assert.equal(cut.length, 2);
  assert.ok(cut[1].endsWith("\u2026"));
  assert.ok(cut.every((l) => l.length <= 12));
  assert.deepEqual(wrapHook("", 10, 2), []);
});

test("font detection prefers an installed bold sans, else null", () => {
  assert.equal(detectFont((p) => p.includes("Liberation"), ["/x/DejaVuSans-Bold.ttf", "/x/LiberationSans-Bold.ttf"]), "/x/LiberationSans-Bold.ttf");
  assert.equal(detectFont(() => false, ["/x/a.ttf"]), null);
});

test("hypergraphics graph: banner in the safe top zone and a time-driven bottom bar", () => {
  const g = buildHypergraphicsFilter({ font: "/f/DejaVuSans-Bold.ttf", durationSec: 29, brandFile: "/t/b.txt", hookFiles: ["/t/h0.txt", "/t/h1.txt"] }).join(";");
  assert.match(g, /drawbox=x=48:y=70:w=984:h=140/);
  assert.match(g, /textfile='\/t\/h1\.txt':expansion=none/);
  assert.match(g, /overlay=x='-w\+w\*min\(1\\,t\/29\.000\)'/);
  assert.match(g, /\[vout\]$/);
});

test("audio mix ducks music under voice; no voice track uses music alone", () => {
  const voiced = buildAudioMixFilter({ hasVoice: true, durationSec: 29 }).join(";");
  assert.match(voiced, /volume=0\.15/);
  assert.match(voiced, /sidechaincompress/);
  const silent = buildAudioMixFilter({ hasVoice: false, durationSec: 29 }).join(";");
  assert.doesNotMatch(silent, /\[0:a\]/);
  assert.ok(MUSIC_BPM >= 128 && MUSIC_BPM <= 136);
});

test("enhance args: map outputs correctly per option combination", () => {
  const base = { rawPath: "/r.mp4", outPath: "/o.mp4", durationSec: 20, hasVoice: true };
  const full = buildEnhanceArgs({ ...base, musicPath: "/m.wav", hypergraphics: { font: "/f.ttf", brandFile: "/b", hookFiles: ["/h"] } });
  assert.deepEqual(full.filter((a) => a === "[vout]" || a === "[aout]"), ["[vout]", "[aout]"]);
  assert.ok(full.includes("libx264"));
  const musicOnly = buildEnhanceArgs({ ...base, musicPath: "/m.wav", hypergraphics: null });
  assert.ok(musicOnly.includes("copy") && musicOnly.includes("0:v:0"));
  const videoOnly = buildEnhanceArgs({ ...base, musicPath: null, hypergraphics: { font: "/f.ttf", brandFile: "/b", hookFiles: [] } });
  assert.ok(videoOnly.includes("0:a:0") && !videoOnly.includes("[aout]"));
  const noAudio = buildEnhanceArgs({ ...base, hasVoice: false, musicPath: null, hypergraphics: { font: "/f.ttf", brandFile: "/b", hookFiles: [] } });
  assert.ok(!noAudio.includes("0:a:0") && !noAudio.includes("aac"));
});

test("thumbnail args are 1080x1920 and work without a font", () => {
  const args = buildThumbnailArgs({ rawPath: "/r.mp4", atSec: 1.5, outPath: "/t.png", font: null, brandFile: "/b", hookFiles: [] });
  const vf = args[args.indexOf("-vf") + 1];
  assert.match(vf, /crop=1080:1920/);
  assert.doesNotMatch(vf, /drawtext/);
  assert.equal(thumbnailTime(29), 1.5);
  assert.equal(thumbnailTime(5), 1);
});

test("withFallback uses the raw clip when enhancement fails or returns nothing", async () => {
  assert.deepEqual(await withFallback(async () => "enh", async () => "raw"), { value: "enh", enhanced: true });
  assert.deepEqual(await withFallback(async () => { throw new Error("ffmpeg"); }, async () => "raw"), { value: "raw", enhanced: false });
  assert.deepEqual(await withFallback(async () => null, async () => "raw"), { value: "raw", enhanced: false });
  assert.deepEqual(await withFallback(async () => null, async () => { throw new Error("x"); }), { value: null, enhanced: false });
});

test("serial queue runs one task at a time and survives failures", async () => {
  const q = createSerialQueue();
  let active = 0;
  let peak = 0;
  const task = (fail = false) => async () => {
    active++; peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
    if (fail) throw new Error("boom");
    return 1;
  };
  const results = await Promise.allSettled([q.add(task()), q.add(task(true)), q.add(task())]);
  assert.equal(peak, 1);
  assert.deepEqual(results.map((r) => r.status), ["fulfilled", "rejected", "fulfilled"]);
});
