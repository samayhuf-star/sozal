import assert from "node:assert/strict";
import { test } from "node:test";

import { appStoreRefs, isBlockPage, readCheck, readScreens } from "@/lib/autopilot/shorts-screens";
import { brandFacts, buildShortsPrompt, patiently, sameHook, shortProblems } from "@/lib/autopilot/shorts-prompt";
import { shortSoundtrack } from "@/lib/creative/shorts-audio";
import { shortCompositionHtml, textWidth } from "@/lib/creative/shorts-composition";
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

const screen = { x: 0.1, y: 0.2, w: 0.8, h: 0.8 };
const shot = { src: "data:image/jpeg;base64,AA", width: 1290, height: 2796, screen, elements: [{ label: "Start", box: { x: 0.2, y: 0.4, w: 0.5, h: 0.05 } }] };

test("app scenes use real screens, and wrong references fall back to something drawable", () => {
  const app = { shots: [shot, { ...shot, elements: [] }] };
  assert.notEqual(cleanScene({ heading: "Go", visual: "app" })?.visual, "app");
  assert.deepEqual(cleanScene({ heading: "Go", visual: "app", effect: "tap", screen: 0, to: 9, element: "start" }, app)?.app, { effect: "tap", shot: 0, to: 1, element: shot.elements[0].box });
  assert.equal(cleanScene({ heading: "Go", visual: "app", effect: "tap", screen: 1 }, app)?.app?.effect, "scan");
  assert.equal(cleanScene({ heading: "Go", visual: "app", effect: "fan", screen: 0 }, app)?.app?.effect, "scan");
  const spec = buildShortSpec({ brand: "B", hook: "Stop", scenes: ["tap", "lift", "scan"].map((effect) => ({ heading: effect, visual: "app", effect, screen: 0 })), colors, app, seed: 1 });
  const html = shortCompositionHtml(spec);
  assert.ok(html.includes("liftcard") && html.includes('class="beam"') && !/NaN|undefined/.test(html.split("<script>")[1]));
});

test("App Store links and Gemini's boxes are read safely", () => {
  assert.deepEqual(appStoreRefs("https://apps.apple.com/us/app/x-y/id6820685404 and https://apps.apple.com/us/developer/sunny/id6820685406"), { apps: ["6820685404"], developers: ["6820685406"] });
  const good = { n: 0, usable: true, title: "Home", screen: [300, 140, 1000, 860], elements: [{ label: "Go", box: [580, 280, 630, 710] }, { label: "Outside", box: [0, 0, 100, 900] }, { label: "Bad", box: "x" }] };
  const [read] = readScreens({ pictures: [good, { ...good, n: 7 }, { ...good, n: 1, usable: false }] }, 2);
  assert.equal(read.elements.length, 1);
  assert.equal(readScreens({ pictures: [good, { ...good, n: 7 }] }, 2).length, 1);
  assert.deepEqual(readScreens(null, 2), []);
});

test("wide words are measured, and only confirmed parts are kept", () => {
  assert.ok(textWidth("LOG HOW") > textWidth("LITTLE"));
  const html = shortCompositionHtml(buildShortSpec({ brand: "B", hook: "WOW MOM WHO", scenes, colors, seed: 2 }));
  for (const row of html.matchAll(/class="ri[^"]*" style="font-size:(\d+)px">([^<]+)</g)) assert.ok(Number(row[1]) * textWidth(row[2].toUpperCase()) <= 937);
  assert.ok(isBlockPage("krosz.com\nPerforming security verification") && !isBlockPage("Passport & Visa Photo Checker. Free travel tool."));
  assert.deepEqual([...readCheck({ good: [1, 9, "0"] }, 3)], [1]);
});

test("a busy Gemini is waited for, other errors are not", async () => {
  let calls = 0;
  const busyTwice = async () => { calls += 1; if (calls < 3) throw new Error("Gemini 503: high demand"); return "ok"; };
  assert.equal(await patiently(busyTwice, [0, 0, 0]), "ok");
  assert.equal(calls, 3);
  calls = 0;
  await assert.rejects(patiently(async () => { calls += 1; throw new Error("The key is invalid."); }, [0, 0]));
  assert.equal(calls, 1);
});

test("cut-off and near-repeat opening lines are sent back", () => {
  assert.ok(sameHook("Bad ledger math", "Bad ledger math mistakes"));
  assert.ok(sameHook("Log real moods", "Log your real moods"));
  assert.ok(!sameHook("Stop hitting snooze", "Ignoring every alarm"));
  assert.ok(!sameHook("Your phone is blind", "Your phone storage lies"));
});
