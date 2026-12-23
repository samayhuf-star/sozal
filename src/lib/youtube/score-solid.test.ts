import assert from "node:assert/strict";
import test from "node:test";

import { optimizeVideo, type OptimizeInput } from "@/lib/youtube/optimizer";
import { ESTIMATE_CAP, scoreVideoPost } from "@/lib/youtube/post-score";
import { isSimilar, similarPerformanceFor } from "@/lib/youtube/score-context";

const ORIGIN = "https://sozal.pro";
const COURSE = "Pay-Per-Call Starter";

const template: OptimizeInput = {
  title: "Ep 4: Finding and Reading Live Offers (and Getting Approved)",
  description: "",
  hashtags: ["PayPerCall", "PayPer", "PerCall", "LiveOffers"],
  thumbnailUrl: null,
  customThumbnail: false,
  course: COURSE,
  episodeNumber: 4,
};

function again(input: OptimizeInput, result: ReturnType<typeof optimizeVideo>): OptimizeInput {
  return { ...input, title: result.title, description: result.description, hashtags: result.hashtags, thumbnailUrl: result.thumbnailUrl };
}

test("optimize is idempotent: a second run changes nothing and never raises the score", () => {
  const first = optimizeVideo(template, ORIGIN);
  const second = optimizeVideo(again(template, first), ORIGIN);
  assert.equal(second.after, first.after);
  assert.equal(second.before, first.after);
  assert.deepEqual(second.changes, []);
  assert.equal(second.title, first.title);
  assert.equal(second.description, first.description);
  assert.deepEqual(second.hashtags, first.hashtags);
});

test("pressing optimize many times on template text and a Sozal card never reaches 100", () => {
  let input = template;
  let last = 0;
  for (let i = 0; i < 6; i += 1) {
    const result = optimizeVideo(input, ORIGIN);
    assert.ok(result.after <= ESTIMATE_CAP, "capped without a rating or real views");
    if (i > 0) assert.ok(result.after <= last, "a repeat run must not raise the score");
    last = result.after;
    input = again(input, result);
  }
  assert.ok(last < 100);
});

test("without owner rating or performance the score is an estimate capped at 80", () => {
  const great = { title: "Why Most Pay-Per-Call Offers Fail: 5 Mistakes to Avoid", description: "x".repeat(400), hashtags: ["PayPerCall", "AffiliateMarketing", "CallTracking"], thumbnailUrl: null, course: COURSE };
  const score = scoreVideoPost(great);
  assert.equal(score.estimate, true);
  assert.ok(score.overall <= ESTIMATE_CAP);
  const rated = scoreVideoPost({ ...great, ownerRating: 10 });
  assert.equal(rated.estimate, false);
  assert.ok(rated.overall >= score.overall);
});

test("a low owner rating keeps a polished video low", () => {
  const great = { title: "Why Most Pay-Per-Call Offers Fail: 5 Mistakes to Avoid", description: "x".repeat(400), hashtags: ["PayPerCall", "AffiliateMarketing", "CallTracking"], thumbnailUrl: null, course: COURSE };
  assert.ok(scoreVideoPost({ ...great, ownerRating: 2 }).overall < scoreVideoPost({ ...great, ownerRating: 9 }).overall);
});

test("similar past videos come only from real history", () => {
  assert.equal(similarPerformanceFor("Cold Email Icebreaker Formula", []), null);
  const history = [
    { title: "Cold Email: Scratch to Expert", views: 14, likes: 0 },
    { title: "Why Your Cold Emails Land in Spam", views: 200, likes: 5 },
    { title: "AI SEO, GEO & AIO 2027", views: 149, likes: 1 },
    { title: "Get 500 Free B2B Leads from Google Maps", views: 54, likes: 0 },
  ];
  const perf = similarPerformanceFor("The 4-Line Cold Email That Books Calls", history);
  assert.ok(perf);
  assert.equal(perf.similarCount, 1);
  assert.equal(perf.avgViews, 14);
  assert.equal(perf.channelAvgViews, 104);
  assert.equal(similarPerformanceFor("Pest Control, Plumbing and HVAC", history), null);
  assert.ok(isSimilar("Cold Email Icebreaker Formula", "Cold Email: Scratch to Expert"));
  assert.ok(!isSimilar("Pest Control, Plumbing and HVAC", "AI SEO, GEO & AIO 2027"));
});
