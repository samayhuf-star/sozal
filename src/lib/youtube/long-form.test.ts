import assert from "node:assert/strict";
import test from "node:test";

import { filterVideos, isShortVideo, type ClipSourceVideo } from "./long-form";

const v = (id: string, extra: Partial<ClipSourceVideo> = {}): ClipSourceVideo => ({
  id, title: `Video ${id}`, caption: "", url: `https://www.youtube.com/watch?v=${id}`, thumbnail: "", postedAt: "2026-01-01T00:00:00Z", views: 0, isShort: false, ...extra,
});

const list = [
  v("a", { views: 5, postedAt: "2026-01-01T00:00:00Z" }),
  v("b", { isShort: true }),
  v("c", { url: "https://www.youtube.com/shorts/c" }),
  v("d", { title: "Fun #Shorts" }),
  v("e", { caption: "hello #shorts", views: 50, postedAt: "2026-03-01T00:00:00Z" }),
  v("f", { title: "Deep dive", views: 10, postedAt: "2026-02-01T00:00:00Z" }),
];

test("Shorts are detected by flag, url and hashtag", () => {
  assert.deepEqual(list.map((x) => isShortVideo(x)), [false, true, true, true, true, false]);
  assert.equal(isShortVideo(v("g", { title: "#shortsfeed" })), false);
});

test("long-form only by default, everything with showAll", () => {
  assert.deepEqual(filterVideos(list).map((x) => x.id), ["f", "a"]);
  assert.equal(filterVideos(list, { showAll: true }).length, 6);
});

test("search and sort", () => {
  assert.deepEqual(filterVideos(list, { query: "deep" }).map((x) => x.id), ["f"]);
  assert.deepEqual(filterVideos(list, { sort: "oldest" }).map((x) => x.id), ["a", "f"]);
  assert.deepEqual(filterVideos(list, { sort: "views" }).map((x) => x.id), ["f", "a"]);
  assert.deepEqual(filterVideos([], {}), []);
});
