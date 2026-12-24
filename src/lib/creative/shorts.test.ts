import assert from "node:assert/strict";
import { test } from "node:test";

import { brandFacts, buildShortsPrompt, shortProblems } from "@/lib/autopilot/shorts-prompt";
import { shortSoundtrack } from "@/lib/creative/shorts-audio";
import { shortCompositionHtml } from "@/lib/creative/shorts-composition";
import { buildShortSpec, cleanScene, shortTimeline, SHORT_MAX_SEC, stackRows } from "@/lib/creative/shorts-spec";

const colors = { background: "#0B1030", accent: "#38BDF8", text: "#FFFFFF" };
const scenes = Array.from({ length: 9 }, (_, i) => ({ heading: `Scene ${i}`, visual: "checklist", items: ["One", "Two"] }));

test("a Short always stays under 25 seconds, with the hook done at about 2 seconds and cuts on whole frames", () => {
  for (let seed = 0; seed < 30; seed += 1) {
    const spec = buildShortSpec({ brand: "B", hook: "Stop doing this", scenes, colors, seed });
    const { durationSec, sections } = shortTimeline(spec);
    assert.ok(durationSec < SHORT_MAX_SEC && durationSec > 10);
    assert.ok(sections[0].end <= 2.0001);
    for (const section of sections) assert.ok(Math.abs(section.end * 30 - Math.round(section.end * 30)) < 1e-6);
  }
});

test("scenes with missing items still draw something", () => {
  assert.equal(cleanScene({ heading: "" }), null);
  assert.equal(cleanScene({ heading: "Fast", visual: "counter", items: ["many"] })?.items.length, 3);
  assert.equal(cleanScene({ heading: "Fast", visual: "nope", items: ["a", "b"] })?.visual, "checklist");
});

test("text rows never exceed the limit", () => {
  assert.ok(stackRows("one two three four five six", 3).length <= 3);
});

test("the composition escapes text and the soundtrack matches the length", () => {
  const spec = buildShortSpec({ brand: "<b>", hook: "<script>alert</script>", scenes, colors, seed: 3 });
  assert.ok(!shortCompositionHtml(spec).includes("<script>alert"));
  assert.equal((shortSoundtrack(spec).length - 44) / 4, Math.round(shortTimeline(spec).durationSec * 44100));
});

test("invented numbers, weak hooks and repeats are sent back", () => {
  const brand = { name: "Klenzer", valueProps: "Cleans 3 kinds of clutter" };
  const facts = brandFacts(brand);
  const good = { hook: "Your storage is lying", caption: "Clean 3 kinds of clutter.", scenes: [{ heading: "A" }, { heading: "B" }, { heading: "C" }] };
  assert.deepEqual(shortProblems(good, { facts, usedHooks: [] }), []);
  assert.equal(shortProblems({ ...good, caption: "Loved by 50000 users" }, { facts, usedHooks: [] }).length, 1);
  assert.equal(shortProblems({ ...good, hook: "Introducing the new app" }, { facts, usedHooks: [] }).length, 1);
  assert.equal(shortProblems(good, { facts, usedHooks: ["your storage is lying"] }).length, 1);
  assert.ok(buildShortsPrompt({ brand, dates: ["2027-01-01"], recent: [], usedHooks: [] }).includes("FIRST 2 SECONDS"));
});
