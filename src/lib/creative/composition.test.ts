import assert from "node:assert/strict";
import test from "node:test";

import { compositionHtml } from "./composition";
import { buildCreativeSpec } from "./spec";

const input = { brand: "Klenzer", hook: "Free 4 GB of phone storage", cta: "Get the app", linkText: "https://apps.apple.com/x", scenes: [{ heading: "Scan", body: "Fast" }, { heading: "Tap" }, { heading: "Done" }, { heading: "Again" }] };

test("html is a HyperFrames composition with the hook composed at t=0", () => {
  const spec = buildCreativeSpec({ ...input, format: "REEL" });
  const html = compositionHtml(spec);
  assert.match(html, /data-composition-id="main"/);
  assert.match(html, /data-width="1080" data-height="1920"/);
  assert.match(html, /window\.__timelines\["main"\] = tl/);
  const hook = /<section id="s0"[^>]*data-start="0"[^>]*>[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
  assert.ok(hook.includes("storage") && hook.includes("Free"));
  assert.ok(!/from\(\s*"#s0|fromTo\(sel \+ " \.wi"[^;]*sec\.k === "hook"/.test(html), "hook words are not animated in from nothing");
});

test("no network references and no random or clock at render time", () => {
  const html = compositionHtml(buildCreativeSpec({ ...input, format: "GIF", linkText: "apps.apple.com/x" }));
  assert.ok(!/(src|href)="https?:/.test(html));
  assert.ok(!/@import|url\(["']?https?:/.test(html));
  assert.ok(!/Math\.random|Date\.now|new Date/.test(html));
  assert.equal(html, compositionHtml(buildCreativeSpec({ ...input, format: "GIF", linkText: "apps.apple.com/x" })), "deterministic");
});

test("user text is escaped", () => {
  const html = compositionHtml(buildCreativeSpec({ ...input, format: "REEL", brand: `<img src=x onerror=alert(1)>`, hook: `"><script>alert(1)</script>`, logoDataUri: `javascript:alert(1)` }));
  assert.ok(!html.includes("<script>alert(1)"));
  assert.ok(!html.includes("<img src=x"));
  assert.ok(!html.includes("javascript:"));
});

test("a valid logo data URI is kept", () => {
  const html = compositionHtml(buildCreativeSpec({ ...input, format: "REEL", logoDataUri: "data:image/png;base64,AAAA" }));
  assert.ok(html.includes('src="data:image/png;base64,AAAA"'));
});
