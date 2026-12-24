import assert from "node:assert/strict";
import { test } from "node:test";

import { tappableCaption } from "@/lib/social-copy/links";
import { publishOverrides } from "@/lib/social-copy/platform";

const APP = "Create GST invoices with your voice. Download now: https://apps.apple.com/app/id6835238986 #iOSApp #AppStore";

test("a URL becomes 'link in bio' on Instagram and TikTok, hashtags stay", () => {
  for (const platform of ["INSTAGRAM", "TIKTOK", "TIKTOK_BUSINESS"]) {
    assert.equal(tappableCaption(platform, APP), "Create GST invoices with your voice. Download now: link in bio 👆 #iOSApp #AppStore");
  }
});

test("networks with tappable links keep the caption untouched", () => {
  for (const platform of ["FACEBOOK", "X", "LINKEDIN", "THREADS", "BLUESKY", "YOUTUBE", "QUORA"]) assert.equal(tappableCaption(platform, APP), APP);
});

test("captions without a URL are untouched, plain domains included", () => {
  const text = "Check krosz.com  before you apply.\n\n\n#visa";
  assert.equal(tappableCaption("INSTAGRAM", text), text);
});

test("one mention only: extra links and their labels go", () => {
  assert.equal(tappableCaption("INSTAGRAM", "Hook\n\nApp Store: https://a.com/x\nWebsite: https://b.com\n\n#tag"), "Hook\n\nApp Store: link in bio 👆\n\n#tag");
  assert.equal(tappableCaption("INSTAGRAM", "Hook\nLink in bio\nhttps://a.com/x\n#tag"), "Hook\nLink in bio\n#tag");
});

test("sentence punctuation around a URL survives", () => {
  assert.equal(tappableCaption("INSTAGRAM", "Get it at https://a.com/x."), "Get it at link in bio 👆.");
});

test("publish: only the Instagram target is rewritten", () => {
  const out = publishOverrides(APP, [
    { platform: "INSTAGRAM", accountId: "ig" },
    { platform: "FACEBOOK", accountId: "fb" },
    { platform: "TIKTOK", accountId: "tt", override: "Mine https://a.com/x" },
    { platform: "INSTAGRAM", accountId: "ig2", override: "No link here" },
  ]);
  assert.deepEqual(out.map((o) => o.accountId), ["ig", "tt", "ig2"]);
  assert.ok(out.slice(0, 2).every((o) => !o.caption.includes("http") && o.caption.includes("link in bio")));
  assert.equal(out[2].caption, "No link here");
});
