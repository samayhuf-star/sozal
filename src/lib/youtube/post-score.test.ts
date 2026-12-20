import assert from "node:assert/strict";
import test from "node:test";

import { averageScore, parseHashtagInput, scoreVideoPost } from "@/lib/youtube/post-score";

test("overall is the exact rounded average of the six factor scores", () => {
  assert.equal(averageScore([0, 100, 50, 50, 50, 50]), 50);
  assert.equal(averageScore([100, 100, 100, 100, 100, 99]), 100);
  assert.equal(averageScore([0, 0, 0, 0, 0, 1]), 0);
  assert.equal(averageScore([1, 1, 1, 0, 0, 0]), 1);
  assert.equal(averageScore([]), 0);
  const result = scoreVideoPost({ title: "Why Your Cold Emails Land in Spam: 5 Fixes", description: "Learn how to fix SPF, DKIM and DMARC in 10 minutes.\n- Step 1\n- Step 2\nWatch the full guide: https://example.com " + "x".repeat(200), hashtags: ["coldemail", "spf", "dmarc"], thumbnailUrl: "https://cdn.example.com/t.jpg", customThumbnail: true });
  assert.equal(result.factors.length, 6);
  assert.deepEqual(result.factors.map((f) => f.key).sort(), ["audience", "description", "hashtags", "thumbnail", "title", "topic"]);
  const sum = result.factors.reduce((total, f) => total + f.score, 0);
  assert.equal(result.overall, Math.round(sum / 6));
  assert.ok(result.overall >= 80, "a complete post scores high, got " + result.overall);
  for (const f of result.factors) assert.ok(f.score >= 0 && f.score <= 100);
});

test("missing pieces score zero and placeholders are not rewarded", () => {
  const empty = scoreVideoPost({ title: "Episode 2 (title pending)", description: "", hashtags: [], thumbnailUrl: null });
  const byKey = Object.fromEntries(empty.factors.map((f) => [f.key, f.score]));
  assert.equal(byKey.thumbnail, 0);
  assert.equal(byKey.description, 0);
  assert.equal(byKey.title, 0);
  assert.equal(byKey.hashtags, 0);
  assert.equal(byKey.audience, 0);
  assert.equal(byKey.topic, 5);
  assert.equal(empty.overall, 1);
});

test("score is deterministic and reacts to edits", () => {
  const base = { title: "Technical SEO Audit in 10 Minutes", description: "", hashtags: [], thumbnailUrl: null };
  assert.deepEqual(scoreVideoPost(base), scoreVideoPost({ ...base }));
  const better = scoreVideoPost({ ...base, hashtags: ["seo", "audit", "technicalseo"], thumbnailUrl: "https://x.test/a.png", customThumbnail: true });
  assert.ok(better.overall > scoreVideoPost(base).overall);
  const tooMany = scoreVideoPost({ ...base, hashtags: Array.from({ length: 15 }, (_, i) => "tag" + i) });
  const ok = scoreVideoPost({ ...base, hashtags: ["seo", "audit", "technicalseo"] });
  assert.ok(ok.factors.find((f) => f.key === "hashtags")!.score > tooMany.factors.find((f) => f.key === "hashtags")!.score);
});

test("hashtag input is cleaned and de-duplicated", () => {
  assert.deepEqual(parseHashtagInput("#SEO, seo  #ai-tools x #cold_email"), ["SEO", "cold_email"]);
});
