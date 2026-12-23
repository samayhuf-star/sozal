import assert from "node:assert/strict";
import test from "node:test";

import { MAX_BLOCK_CHARS, buildTasteProfile, engagementRaw, engagementRatios, formatLabel, tasteBlock, type LearningPost } from "./learning";

const target = (account: string, views: number, likes = 0, comments = 0, shares = 0, synced = true) => ({ socialAccountId: account, views, likes, comments, shares, synced });
const post = (id: string, over: Partial<LearningPost> = {}): LearningPost => ({ id, title: `Title ${id}`, caption: `Caption ${id}`, kind: "GIF", ownerRating: null, targets: [], ...over });

test("engagement weights: views + 5 likes + 10 comments + 10 shares", () => {
  assert.equal(engagementRaw({ views: 100, likes: 2, comments: 3, shares: 1 }), 100 + 10 + 30 + 10);
  assert.equal(engagementRaw({ views: null, likes: null, comments: null, shares: null }), 0);
});

test("ratios are per account and skip unsynced posts", () => {
  const posts = [
    ...[100, 100, 100, 700].map((v, i) => post(`a${i}`, { targets: [target("small", v)] })),
    ...[10000, 10000, 10000, 10000].map((v, i) => post(`b${i}`, { targets: [target("big", v)] })),
    post("nosync", { targets: [target("small", 0, 0, 0, 0, false)] }),
  ];
  const ratios = engagementRatios(posts);
  assert.equal(ratios.has("nosync"), false);
  assert.equal(ratios.get("a3"), 700 / 250);
  assert.equal(ratios.get("b0"), 1);
});

test("an account with fewer than 4 readings gives no ratio", () => {
  const ratios = engagementRatios([post("x", { targets: [target("a", 5)] }), post("y", { targets: [target("a", 500)] })]);
  assert.equal(ratios.size, 0);
});

test("owner rating decides: 8-10 do more, 1-4 avoid, 5-7 neither", () => {
  const profile = buildTasteProfile([
    post("love", { ownerRating: 9 }),
    post("meh", { ownerRating: 6 }),
    post("hate", { ownerRating: 2 }),
    post("ok", { ownerRating: 8 }),
  ]);
  assert.deepEqual(profile.doMore.map((e) => e.id), ["love", "ok"]);
  assert.deepEqual(profile.avoid.map((e) => e.id), ["hate"]);
  assert.equal(profile.ratedCount, 4);
});

test("a high rating beats weak numbers", () => {
  const posts = [
    post("loved", { ownerRating: 9, targets: [target("a", 1)] }),
    ...[1000, 1000, 1000].map((v, i) => post(`o${i}`, { targets: [target("a", v)] })),
  ];
  const profile = buildTasteProfile(posts);
  assert.ok(profile.doMore.some((e) => e.id === "loved"));
});

test("unrated posts need strong numbers; ratings rank above numbers", () => {
  const posts = [
    ...[100, 100, 100, 100, 100, 1200].map((v, i) => post(`n${i}`, { targets: [target("a", v)] })),
    post("rated", { ownerRating: 8 }),
  ];
  const profile = buildTasteProfile(posts);
  assert.deepEqual(profile.doMore.map((e) => e.id), ["rated", "n5"]);
  assert.equal(profile.metricPostCount, 6);
});

test("low engagement unrated post goes to avoid", () => {
  const posts = [10, 1000, 1000, 1000, 1000].map((v, i) => post(`p${i}`, { targets: [target("a", v)] }));
  assert.deepEqual(buildTasteProfile(posts).avoid.map((e) => e.id), ["p0"]);
});

test("no data gives an empty profile and an empty block", () => {
  const profile = buildTasteProfile([post("a"), post("b", { targets: [target("x", 3, 0, 0, 0, false)] })]);
  assert.equal(profile.doMore.length + profile.avoid.length, 0);
  assert.equal(tasteBlock(profile), "");
});

test("block lists do-more and avoid examples and stays under the cap", () => {
  const long = "x".repeat(900);
  const posts = Array.from({ length: 20 }, (_, i) => post(`r${i}`, { ownerRating: i % 2 ? 10 : 1, caption: long, title: long }));
  const block = tasteBlock(buildTasteProfile(posts));
  assert.match(block, /Do more of this kind of post/);
  assert.match(block, /Avoid posts like these/);
  assert.match(block, /you scored it 10\/10/);
  assert.ok(block.length <= MAX_BLOCK_CHARS);
});

test("formatLabel", () => {
  assert.equal(formatLabel([{ kind: "VIDEO", contentType: "video/mp4" }]), "Reel");
  assert.equal(formatLabel([{ kind: "IMAGE", contentType: "image/gif" }]), "GIF");
  assert.equal(formatLabel([{ kind: "IMAGE", contentType: "image/png" }, { kind: "IMAGE", contentType: "image/png" }]), "Carousel");
  assert.equal(formatLabel([]), "Text");
});
