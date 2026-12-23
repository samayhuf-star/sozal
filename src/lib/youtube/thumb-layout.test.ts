import assert from "node:assert/strict";
import test from "node:test";

import { cleanThumbTitle, layoutThumb, textWidth, THUMB_TEXT_MAX_WIDTH, THUMB_TITLE_MAX_HEIGHT, THUMB_TRACKING } from "@/lib/youtube/thumb-layout";

const samples = [
  "Pay Per Call Explained: How a Phone Call Becomes a Payout",
  "Finding and Reading Live Offers (and Getting Approved)",
  "Compliance Basics: TCPA, Consent, Call Recording, DNC",
  "Wallets",
  "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW",
  "https://example.com/a/really/long/path/that/never/breaks/for/a/space/and/keeps/going/and/going/forever",
  "Reading and approved ".repeat(10),
];

test("generated thumbnail text always fits inside the 1280x720 safe margins", () => {
  for (const title of samples) {
    const layout = layoutThumb({ title, course: "A Very Long Course Name That Would Run Off The Right Edge Of The Card", episode: 12 });
    assert.ok(layout.maxLineWidth <= THUMB_TEXT_MAX_WIDTH, `${title.slice(0, 30)}: widest line ${layout.maxLineWidth}`);
    assert.ok(layout.titleHeight <= THUMB_TITLE_MAX_HEIGHT, `${title.slice(0, 30)}: height ${layout.titleHeight}`);
    for (const line of layout.titleLines) assert.ok(textWidth(line, layout.titleSize, THUMB_TRACKING) <= THUMB_TEXT_MAX_WIDTH);
    assert.ok(textWidth(layout.course, layout.courseSize, 2) <= THUMB_TEXT_MAX_WIDTH - 210);
    assert.ok(layout.fits);
  }
});

test("short titles stay big, long ones shrink and wrap, absurd ones still fit", () => {
  const short = layoutThumb({ title: "Wallets" });
  const long = layoutThumb({ title: samples[0] });
  assert.ok(short.titleSize >= long.titleSize && short.titleLines.length < long.titleLines.length);
  assert.ok(long.titleLines.length >= 2);
  assert.equal(short.truncated, false);
  const absurd = layoutThumb({ title: "word ".repeat(80) });
  // Titles are capped at 160 characters, which always fits at the smallest size; the ellipsis path is a safety net.
  assert.equal(absurd.truncated, false);
  assert.ok(absurd.fits);
});

test("series prefixes are dropped from the card title", () => {
  assert.equal(cleanThumbTitle("Ep 3: Wallets"), "Wallets");
  assert.equal(cleanThumbTitle("Pay-Per-Call #4: Live Offers"), "Live Offers");
  assert.equal(cleanThumbTitle("Live Offers (Ep 4)"), "Live Offers");
  assert.equal(cleanThumbTitle(""), "New video");
});
