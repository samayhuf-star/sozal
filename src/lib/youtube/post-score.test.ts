import assert from "node:assert/strict";
import test from "node:test";

import { ESTIMATE_CAP, isJunkTag, parseHashtagInput, scoreVideoPost, WEIGHTS, type ScoreInput } from "@/lib/youtube/post-score";
import { analyseGeneratedThumb, isGeneratedThumbUrl, type ThumbnailAnalysis } from "@/lib/youtube/thumbnail-analysis";
import { isPrivateAddress } from "@/lib/youtube/address-guard";

const GEN = "https://sozal.pro/api/youtube-schedule/thumb?t=Call%20Tracking%20Panel%20Tour&c=Pay-Per-Call%20Starter&e=6";
const IMG = "https://cdn.example.com/t.jpg";
const goodImage: ThumbnailAnalysis = { kind: "image", url: IMG, width: 1280, height: 720, luminance: 0.45, contrast: 0.2, bytes: 400_000 };

const base: ScoreInput = {
  title: "Why Your Cold Emails Land in Spam: 5 Fixes That Work",
  description: "Learn why cold emails land in spam and how to fix SPF, DKIM and DMARC in 10 minutes.\n- Step 1\n- Step 2\n" + "x".repeat(200),
  hashtags: ["coldemail", "spam", "dmarc"],
  thumbnailUrl: IMG,
  thumbnailAnalysis: goodImage,
};
const factor = (input: ScoreInput, key: string) => scoreVideoPost(input).factors.find((f) => f.key === key)!;

test("five weighted parts, weights add to 100, every part has a reason", () => {
  assert.equal(Object.values(WEIGHTS).reduce((a, b) => a + b, 0), 100);
  assert.deepEqual(WEIGHTS, { thumbnail: 30, title: 25, ownerRating: 20, performance: 15, descriptionTags: 10 });
  const result = scoreVideoPost(base);
  assert.deepEqual(result.factors.map((f) => f.key), ["thumbnail", "title", "ownerRating", "performance", "descriptionTags"]);
  for (const f of result.factors) assert.ok(f.reason.length > 10);
});

test("parts that cannot be judged are left out and the rest are reweighted", () => {
  const result = scoreVideoPost(base);
  const rating = result.factors.find((f) => f.key === "ownerRating")!;
  assert.equal(rating.score, null);
  assert.equal(rating.effectiveWeight, 0);
  const used = result.factors.filter((f) => f.score !== null);
  assert.equal(Math.round(used.reduce((t, f) => t + f.effectiveWeight, 0)), 100);
  const expected = Math.round(used.reduce((t, f) => t + (f.score as number) * f.weight, 0) / used.reduce((t, f) => t + f.weight, 0));
  // No rating and no real results: the reweighted average is shown as an estimate, capped.
  assert.equal(result.estimate, true);
  assert.equal(result.overall, Math.min(expected, ESTIMATE_CAP));

  const rated = scoreVideoPost({ ...base, ownerRating: 10, similarPerformance: { similarCount: 5, avgViews: 2000, avgLikes: 120, channelAvgViews: 1000 } });
  assert.equal(rated.factors.find((f) => f.key === "ownerRating")!.score, 100);
  assert.equal(rated.factors.find((f) => f.key === "performance")!.score, 100);
  assert.equal(rated.factors.reduce((t, f) => t + f.effectiveWeight, 0), 100);
  const low = scoreVideoPost({ ...base, ownerRating: 2 });
  assert.ok(low.overall < scoreVideoPost(base).overall, "a low owner rating pulls the score down");
  assert.equal(scoreVideoPost({ ...base, similarPerformance: { similarCount: 2, avgViews: 9, channelAvgViews: 1 } }).factors.find((f) => f.key === "performance")!.score, null, "fewer than 3 similar videos is not evidence");
});

test("a generated Sozal title card is not a custom thumbnail", () => {
  assert.ok(isGeneratedThumbUrl(GEN));
  const generated = factor({ ...base, thumbnailUrl: GEN, thumbnailAnalysis: null, customThumbnail: true }, "thumbnail");
  const custom = factor(base, "thumbnail");
  assert.ok((generated.score as number) <= 60, "generated cards cap at 60, got " + generated.score);
  assert.match(generated.reason, /template/i);
  assert.ok((custom.score as number) >= 90, "a good 1280x720 image scores high, got " + custom.score);
  assert.equal(analyseGeneratedThumb(GEN).kind, "generated");
});

test("the thumbnail is judged from the image: size, ratio, brightness, contrast, blank", () => {
  const t = (analysis: ThumbnailAnalysis) => factor({ ...base, thumbnailAnalysis: analysis }, "thumbnail").score as number;
  const good = t(goodImage);
  assert.ok(t({ ...goodImage, width: 800, height: 600 }) < good - 20, "4:3 is cropped by YouTube");
  assert.ok(t({ ...goodImage, width: 640, height: 360 }) < good);
  assert.ok(t({ ...goodImage, luminance: 0.04 }) < good - 15, "too dark");
  assert.ok(t({ ...goodImage, contrast: 0.05 }) < good - 10, "flat");
  assert.ok(t({ ...goodImage, contrast: 0.005 }) <= 10, "blank image");
  assert.ok(t({ ...goodImage, bytes: 5_000_000 }) < good);
  assert.equal(t({ kind: "unreachable", url: IMG, reason: "HTTP 404." }), 5);
  assert.equal(factor({ ...base, thumbnailUrl: null, thumbnailAnalysis: null }, "thumbnail").score, 0);
  // Measurements for another URL are not borrowed.
  assert.equal(factor({ ...base, thumbnailUrl: "https://other.example/x.jpg" }, "thumbnail").score, null);
});

test("two different videos get different scores", () => {
  const a = scoreVideoPost(base);
  const b = scoreVideoPost({ ...base, title: "Technical SEO Audit", description: "Short.", hashtags: ["seo"], thumbnailAnalysis: { ...goodImage, luminance: 0.05, contrast: 0.06 } });
  assert.notEqual(a.overall, b.overall);
  assert.ok(a.overall > b.overall);
  assert.deepEqual(scoreVideoPost(base), scoreVideoPost({ ...base }), "deterministic");
});

test("template prefixes and repeated series openers lose title points", () => {
  const plain = factor({ ...base, title: "Call Tracking Panel Tour: What Every Number Means" }, "title").score as number;
  for (const templated of ["Ep 6: Call Tracking Panel Tour: What Every Number Means", "Pay-Per-Call #6: Call Tracking Panel Tour: What Every Number Means", "Call Tracking Panel Tour: What Every Number Means (Ep 6)"]) {
    assert.ok((factor({ ...base, title: templated }, "title").score as number) <= plain - 15, templated);
  }
  const siblings = ["Call Tracking Panel Setup", "Call Tracking Panel Basics", "Something else entirely"];
  const repeated = factor({ ...base, title: "Call Tracking Panel Tour: What Every Number Means", siblingTitles: siblings }, "title");
  assert.ok((repeated.score as number) < plain);
  assert.match(repeated.reason, /open with/);
  const dup = factor({ ...base, title: "Call Tracking Panel Tour", siblingTitles: ["Call Tracking Panel Tour"] }, "title");
  assert.match(dup.reason, /same title/);
  assert.equal(factor({ ...base, title: "Episode 2 (title pending)" }, "title").score, 0);
  assert.ok(plain > (factor({ ...base, title: "Tour" }, "title").score as number), "length and clarity matter");
});

test("junk and fragment hashtags are detected and penalised", () => {
  const ctx = ["Pay Per Call Explained: How a Phone Call Becomes a Payout", "Pay-Per-Call Starter"];
  assert.ok(isJunkTag("PayPer", ctx));
  assert.ok(isJunkTag("PerCall", ctx));
  assert.ok(isJunkTag("ab", ctx));
  assert.ok(!isJunkTag("PayPerCall", ctx));
  assert.ok(!isJunkTag("PhoneCall", ctx));
  const withJunk = scoreVideoPost({ ...base, title: "Pay Per Call Explained: How a Phone Call Becomes a Payout", course: "Pay-Per-Call Starter", hashtags: ["PayPer", "PerCall", "Explained"] });
  const clean = scoreVideoPost({ ...base, title: "Pay Per Call Explained: How a Phone Call Becomes a Payout", course: "Pay-Per-Call Starter", hashtags: ["PayPerCall", "PhoneCall", "Payout"] });
  const junkFactor = withJunk.factors.find((f) => f.key === "descriptionTags")!;
  assert.match(junkFactor.reason, /#PayPer/);
  assert.ok((clean.factors.find((f) => f.key === "descriptionTags")!.score as number) > (junkFactor.score as number));
});

test("hashtag input is cleaned and de-duplicated", () => {
  assert.deepEqual(parseHashtagInput("#SEO, seo  #ai-tools x #cold_email"), ["SEO", "cold_email"]);
});

test("private addresses are never fetched", () => {
  for (const address of ["127.0.0.1", "10.1.2.3", "192.168.0.5", "172.16.0.1", "169.254.169.254", "::1", "fd00::1", "::ffff:127.0.0.1", "0.0.0.0"]) assert.ok(isPrivateAddress(address), address);
  for (const address of ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"]) assert.ok(!isPrivateAddress(address), address);
});
