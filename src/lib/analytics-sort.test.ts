import assert from "node:assert/strict";
import { test } from "node:test";

import type { AnalyticsPost } from "@/lib/analytics";
import { defaultDir, nextDir, parsePostSort, sortAnalyticsPosts } from "./analytics-sort";

const p = (key: string, caption: string, postedAt: string | null, views: number | null, likes: number | null = null): AnalyticsPost => ({
  key, source: "sozal", postId: null, accountId: "a", workspaceId: "w", platform: "youtube", username: "u", caption,
  url: null, postedAt: postedAt ? new Date(postedAt) : null, views, likes, comments: null, shares: null,
});

const posts = [
  p("b", "banana", "2026-12-02T00:00:00Z", 10, 5),
  p("A", "Apple", "2026-12-03T00:00:00Z", null, 1),
  p("c", "cherry", null, 30, null),
  p("e", "", "2026-12-01T00:00:00Z", 20, 9),
];
const keys = (list: AnalyticsPost[]) => list.map((x) => x.key).join(",");

test("post sort is alphabetical and case-insensitive, untitled last", () => {
  assert.equal(keys(sortAnalyticsPosts(posts, "post", "asc")), "A,b,c,e");
  assert.equal(keys(sortAnalyticsPosts(posts, "post", "desc")), "c,b,A,e");
});

test("date sort is chronological with missing dates at the bottom", () => {
  assert.equal(keys(sortAnalyticsPosts(posts, "date", "desc")), "A,b,e,c");
  assert.equal(keys(sortAnalyticsPosts(posts, "date", "asc")), "e,b,A,c");
});

test("numeric sort puts n/a at the bottom in both directions", () => {
  assert.equal(keys(sortAnalyticsPosts(posts, "views", "desc")), "c,e,b,A");
  assert.equal(keys(sortAnalyticsPosts(posts, "views", "asc")), "b,e,c,A");
  assert.equal(keys(sortAnalyticsPosts(posts, "likes", "desc")), "e,b,A,c");
});

test("ties keep original order (stable)", () => {
  const t = [p("1", "x", null, 5), p("2", "y", null, 5), p("3", "z", null, 5)];
  assert.equal(keys(sortAnalyticsPosts(t, "views", "asc")), "1,2,3");
});

test("parse and toggle directions", () => {
  assert.deepEqual(parsePostSort(undefined, undefined), { key: "views", dir: "desc" });
  assert.deepEqual(parsePostSort("post", undefined), { key: "post", dir: "asc" });
  assert.deepEqual(parsePostSort("date", "asc"), { key: "date", dir: "asc" });
  assert.deepEqual(parsePostSort("bogus", "sideways"), { key: "views", dir: "desc" });
  assert.equal(defaultDir("post"), "asc");
  assert.equal(nextDir({ key: "views", dir: "desc" }, "views"), "asc");
  assert.equal(nextDir({ key: "views", dir: "asc" }, "views"), "desc");
  assert.equal(nextDir({ key: "views", dir: "desc" }, "post"), "asc");
  assert.equal(nextDir({ key: "post", dir: "asc" }, "date"), "desc");
});
