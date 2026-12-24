import assert from "node:assert/strict";
import test from "node:test";

import { childLinks, copyProblems, planSlots, publicHttpsUrl, readPage, toolCaption, toolLinks, type ToolCaptionInput, type ToolCopy } from "@/lib/autopilot/tool-posts";
import { weightedLength } from "@/lib/social-copy/weight";

const copy: ToolCopy = {
  problem: "Getting visitors but no leads? Your page may be slow or unclear.",
  what: "Paste your page link and get a score from 0 to 100.",
  benefits: ["Checks speed, SEO and trust", "Lists what to fix first", "Lets you run it again"],
  question: "What score did your page get?",
  short: "Get a 0-100 score for speed, SEO, CTA, trust and mobile, plus a list of what to fix.",
};
const input: ToolCaptionInput = {
  name: "Website / Landing Page Grader",
  copy,
  link: "https://samay.cloud/tools/landing-page-grader",
  signUp: true,
  settings: { sourceUrl: "https://samay.cloud/tools", youtubeUrl: "https://www.youtube.com/@buildwithsamay", joinUrl: "https://www.skool.com/build-with-samay-9654" },
};

test("reads tool links one level down, without guides, repeats or other sites", () => {
  const html = `<a href="/tools/kundli">K</a><a class="x" href="/tools/a-b">A</a><a href='/tools/a-b?x=1'>A</a><a href="/tools/guides">G</a>
    <a href="/tools/a-b/deep">D</a><a href="https://evil.test/tools/z">Z</a><a href="/toolsmith/q">Q</a><a href="/tools">T</a>`;
  assert.deepEqual(toolLinks(html, "https://samay.cloud/tools"), ["https://samay.cloud/tools/a-b", "https://samay.cloud/tools/kundli"]);
  assert.deepEqual(childLinks(html, "https://samay.cloud/tools/a-b"), ["https://samay.cloud/tools/a-b/deep"]);
});

test("reads the heading and text, not scripts", () => {
  const page = readPage(`<body><nav>Menu</nav><main><h1>AI <b>Proposal</b> &amp; Quote</h1><script>bad()</script><p>It&#x27;s free</p></main></body>`);
  assert.equal(page.heading, "AI Proposal & Quote");
  assert.equal(page.text, "AI Proposal & Quote It's free");
});

test("only public https addresses are allowed", () => {
  assert.equal(publicHttpsUrl("https://samay.cloud/tools/"), "https://samay.cloud/tools");
  for (const bad of ["http://samay.cloud", "https://localhost/x", "https://127.0.0.1", "https://169.254.169.254/latest", "https://10.0.0.1", "https://[::1]/", "https://db.internal", "https://u:p@a.com", "https://a.com:8080", "file:///etc/passwd", "nope"]) {
    assert.equal(publicHttpsUrl(bad), null, bad);
  }
});

test("each tool comes once before guides, and no page repeats", () => {
  const slots = planSlots([{ url: "a", guides: ["a1", "a2"] }, { url: "b", guides: ["b1"] }, { url: "c", guides: [] }], 5);
  assert.deepEqual(slots.map((slot) => slot.pageUrl), ["a", "b", "c", "a1", "b1"]);
  assert.equal(new Set(slots.map((slot) => slot.pageUrl)).size, slots.length);
});

test("X and Bluesky fit their limits and keep whole links, even with long text", () => {
  for (const [platform, limit, weigh] of [["X", 280, weightedLength], ["BLUESKY", 300, (v: string) => v.length], ["THREADS", 500, (v: string) => v.length], ["PINTEREST", 500, (v: string) => v.length]] as const) {
    for (const name of [input.name, "Email DNS Checker (SPF / DKIM / DMARC) with a very long name indeed"]) {
      const text = toolCaption(platform, { ...input, name, copy: { ...copy, short: "word ".repeat(24).trim() } });
      assert.ok(weigh(text) <= limit, `${platform} ${weigh(text)}`);
      assert.ok(text.includes(input.link), platform);
    }
  }
  assert.ok(toolCaption("X", input).includes(input.settings.joinUrl));
});

test("Instagram has no links; Facebook has all four", () => {
  assert.doesNotMatch(toolCaption("INSTAGRAM", input), /https?:/);
  assert.match(toolCaption("INSTAGRAM", input), /link in our bio/);
  const facebook = toolCaption("FACEBOOK", input);
  for (const link of [input.link, ...Object.values(input.settings)]) assert.ok(facebook.includes(link), link);
});

test("rejects links, made-up numbers and wrong shapes", () => {
  const page = "Scores 0-100 and checks up to 5,000 emails";
  assert.deepEqual(copyProblems(copy, page), []);
  assert.deepEqual(copyProblems({ ...copy, what: "Checks 5000 emails." }, page), []);
  assert.match(copyProblems({ ...copy, what: "Used by 900 teams." }, page).join(), /900/);
  assert.match(copyProblems({ ...copy, short: "Go to https://x.com" }, page).join(), /link/);
  assert.match(copyProblems({ ...copy, benefits: ["one"] }, page).join(), /exactly 3/);
  assert.ok(copyProblems({} as ToolCopy, page).length > 0);
});
