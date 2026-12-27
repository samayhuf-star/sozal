import assert from "node:assert/strict";
import { test } from "node:test";

import { newVideos, shareCaption } from "@/lib/youtube/share-rules";

const entry = (id: string, publishedAt: string | null, title = "A long video") => ({ id, title, publishedAt, views: 0 });

test("only new, unseen, long videos are picked, oldest first", () => {
  const since = new Date("2026-12-27T00:00:00Z");
  const picked = newVideos([entry("new2", "2026-12-29T00:00:00Z"), entry("old", "2026-12-20T00:00:00Z"), entry("seen", "2026-12-28T00:00:00Z"), entry("new1", "2026-12-28T00:00:00Z"), entry("short", "2026-12-28T00:00:00Z", "Tip #Shorts"), entry("nodate", null)], since, new Set(["seen"]));
  assert.deepEqual(picked.map((item) => item.id), ["new1", "new2"]);
});

test("captions keep the video link, and the short one fits X", () => {
  const { caption, short } = shareCaption({ title: "T".repeat(300), videoId: "abcdefghijk", site: "https://samay.cloud", hashtags: ["#ai", "seo"] });
  assert.match(caption, /watch\?v=abcdefghijk/);
  assert.match(caption, /#ai #seo/);
  assert.match(caption, /samay\.cloud/);
  assert.ok(short.endsWith("watch?v=abcdefghijk") && short.length <= 280);
});
