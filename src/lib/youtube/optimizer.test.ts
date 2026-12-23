import assert from "node:assert/strict";
import test from "node:test";

import { optimizeVideo } from "@/lib/youtube/optimizer";

const ORIGIN = "https://sozal.pro";
const empty = { description: "", hashtags: [] as string[], thumbnailUrl: null, customThumbnail: false };

const titles: Array<[string, string, number | null]> = [
  ["Pay Per Call Explained: How a Phone Call Becomes a Payout", "Pay-Per-Call Starter", 1],
  ["Finding and Reading Live Offers (and Getting Approved)", "Pay-Per-Call Starter", 4],
  ["Compliance Basics: TCPA, Consent, Call Recording, DNC", "Pay-Per-Call Starter", 5],
  ["Call Tracking Panel Tour", "Pay-Per-Call Starter", 6],
  ["Numbers, Number Pools, Campaigns and Targets", "Pay-Per-Call Starter", 7],
  ["Wallets", "Crypto Basics", 2],
  ["Land in Primary Inbox", "", null],
];

test("every real episode scores higher", () => {
  for (const [title, course, episode] of titles) {
    const result = optimizeVideo({ ...empty, title, course, episodeNumber: episode }, ORIGIN);
    assert.ok(result.after >= 75, `${title}: ${result.before} -> ${result.after}`);
    assert.ok(result.after > result.before);
    assert.ok(result.changes.length >= 2);
    assert.ok(result.thumbnailUrl.startsWith(ORIGIN + "/api/youtube-schedule/thumb?"));
  }
});

test("the original title words are kept", () => {
  const result = optimizeVideo({ ...empty, title: "Call Tracking Panel Tour", course: "Pay-Per-Call Starter", episodeNumber: 6 }, ORIGIN);
  assert.match(result.title, /Call Tracking Panel Tour/);
});

test("an already-optimized video is left alone", () => {
  const first = optimizeVideo({ ...empty, title: "Call Tracking Panel Tour", course: "Pay-Per-Call Starter", episodeNumber: 6 }, ORIGIN);
  const second = optimizeVideo({ title: first.title, description: first.description, hashtags: first.hashtags, thumbnailUrl: first.thumbnailUrl, customThumbnail: true, course: "Pay-Per-Call Starter", episodeNumber: 6 }, ORIGIN);
  assert.equal(second.changes.length, 0);
  assert.equal(second.after, first.after);
});

test("nothing is promised that the title does not say", () => {
  const result = optimizeVideo({ ...empty, title: "Why Your Cold Emails Land in Spam", description: "Set up SPF, DKIM and DMARC. #ColdEmail #AISEO", hashtags: ["ColdEmail", "AISEO"], course: null, episodeNumber: null }, ORIGIN);
  assert.equal(result.title, "Why Your Cold Emails Land in Spam");
  assert.doesNotMatch(result.description, /5 steps|step-by-step|next steps|real examples|mistakes/i);
  assert.doesNotMatch(result.description, /#ColdEmail/);
});

test("a real post keeps its own video frame", () => {
  const result = optimizeVideo({ ...empty, thumbnailUrl: "/thumb", title: "Call Tracking Panel Tour", course: null, episodeNumber: null, keepThumbnail: true }, ORIGIN);
  assert.equal(result.thumbnailUrl, "/thumb");
});
