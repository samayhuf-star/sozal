import assert from "node:assert/strict";
import test from "node:test";

import { optimizeVideo } from "@/lib/youtube/optimizer";
import { isGeneratedThumbUrl, type ThumbnailAnalysis } from "@/lib/youtube/thumbnail-analysis";
import { isJunkTag, scoreVideoPost } from "@/lib/youtube/post-score";

const ORIGIN = "https://sozal.pro";
const empty = { description: "", hashtags: [] as string[], thumbnailUrl: null, customThumbnail: false };
const COURSE = "Pay-Per-Call Starter";

test("junk tags are removed and real ones added, with an honest before/after", () => {
  const input = { ...empty, title: "Pay Per Call Explained: How a Phone Call Becomes a Payout", hashtags: ["PayPer", "PerCall", "PayPer"], course: COURSE, episodeNumber: 1 };
  const result = optimizeVideo(input, ORIGIN);
  assert.ok(result.hashtags.length >= 3);
  for (const tag of result.hashtags) assert.ok(!isJunkTag(tag, [input.title, COURSE]), "junk survived: " + tag);
  assert.ok(!result.hashtags.some((tag) => /^(PayPer|PerCall)$/i.test(tag)));
  assert.ok(result.changes.some((c) => /removed/.test(c) && /#PayPer/.test(c)));
  assert.ok(!result.hashtags.some((tag) => /^(tutorial|howto|guide)$/i.test(tag)), "no filler tags");
  assert.equal(result.before, scoreVideoPost({ title: input.title, description: "", hashtags: input.hashtags, thumbnailUrl: null, course: COURSE }).overall);
  assert.ok(result.after >= result.before);
});

test("it does not push every video to the same high score", () => {
  const a = optimizeVideo({ ...empty, title: "Pay Per Call Explained: How a Phone Call Becomes a Payout", course: COURSE, episodeNumber: 1 }, ORIGIN);
  const b = optimizeVideo({ ...empty, title: "Wallets", course: "Crypto Basics", episodeNumber: 2 }, ORIGIN);
  assert.notEqual(a.after, b.after);
  for (const r of [a, b]) assert.ok(r.after < 75, "template thumbnail and stub description cannot reach a high score: " + r.after);
});

test("a series prefix is removed and no words are added", () => {
  const result = optimizeVideo({ ...empty, title: "Ep 6: Call Tracking Panel Tour", course: COURSE, episodeNumber: 6 }, ORIGIN);
  assert.equal(result.title, "Call Tracking Panel Tour");
  const same = optimizeVideo({ ...empty, title: "Call Tracking Panel Tour", course: COURSE, episodeNumber: 6 }, ORIGIN);
  assert.equal(same.title, "Call Tracking Panel Tour");
  assert.doesNotMatch(same.title, /Ep \d|#\d/);
});

test("a missing thumbnail gets a title card that is scored as a template, not custom", () => {
  const result = optimizeVideo({ ...empty, title: "Call Tracking Panel Tour", course: COURSE, episodeNumber: 6 }, ORIGIN);
  assert.ok(isGeneratedThumbUrl(result.thumbnailUrl));
  assert.ok(result.thumbnailUrl.startsWith(ORIGIN + "/api/youtube-schedule/thumb?"));
  assert.ok(result.advice.some((a) => /template/i.test(a)));
  const thumb = scoreVideoPost({ title: result.title, description: result.description, hashtags: result.hashtags, thumbnailUrl: result.thumbnailUrl, course: COURSE, customThumbnail: true }).factors.find((f) => f.key === "thumbnail")!;
  assert.ok((thumb.score as number) <= 60);
});

test("an uploaded thumbnail is never replaced; its problems are reported", () => {
  const url = "https://cdn.example.com/dark.jpg";
  const analysis: ThumbnailAnalysis = { kind: "image", url, width: 1280, height: 720, luminance: 0.03, contrast: 0.2, bytes: 100_000 };
  const result = optimizeVideo({ ...empty, title: "Call Tracking Panel Tour", thumbnailUrl: url, customThumbnail: true, course: COURSE, episodeNumber: 6, thumbnailAnalysis: analysis }, ORIGIN);
  assert.equal(result.thumbnailUrl, url);
  assert.ok(!result.changes.some((c) => /Thumbnail/.test(c)));
  assert.ok(result.advice.some((a) => /dark/.test(a)));
});

test("an existing description and good tags are left alone", () => {
  const result = optimizeVideo({ ...empty, title: "Why Your Cold Emails Land in Spam", description: "Set up SPF, DKIM and DMARC.", hashtags: ["ColdEmail", "Spam", "DMARC"], course: null, episodeNumber: null }, ORIGIN);
  assert.equal(result.description, "Set up SPF, DKIM and DMARC.");
  assert.deepEqual(result.hashtags, ["ColdEmail", "Spam", "DMARC"]);
  assert.equal(result.title, "Why Your Cold Emails Land in Spam");
  assert.ok(!result.changes.some((c) => /Description|Hashtags/.test(c)));
});

test("a real post keeps its own video frame", () => {
  const result = optimizeVideo({ ...empty, thumbnailUrl: "/thumb", title: "Call Tracking Panel Tour", course: null, episodeNumber: null, keepThumbnail: true }, ORIGIN);
  assert.equal(result.thumbnailUrl, "/thumb");
});
