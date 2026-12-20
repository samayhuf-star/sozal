import assert from "node:assert/strict";
import { test } from "node:test";

import { canEmbedVideo, previewAspect, youtubeEmbedUrl } from "./channel-preview";

test("youtubeEmbedUrl builds an autoplaying embed URL", () => {
  assert.equal(youtubeEmbedUrl("dQw4w9WgXcQ"), "https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&playsinline=1");
  assert.equal(youtubeEmbedUrl("abc-DEF_123"), "https://www.youtube.com/embed/abc-DEF_123?autoplay=1&rel=0&playsinline=1");
});

test("youtubeEmbedUrl rejects ids that are not YouTube ids", () => {
  assert.equal(youtubeEmbedUrl(""), null);
  assert.equal(youtubeEmbedUrl("../evil"), null);
  assert.equal(youtubeEmbedUrl("abc?x=1"), null);
  assert.equal(youtubeEmbedUrl("https://example.com"), null);
});

test("previewAspect is 9:16 for Shorts and 16:9 for standard videos", () => {
  assert.equal(previewAspect({ isShort: true }), "9:16");
  assert.equal(previewAspect({ isShort: false }), "16:9");
});

test("private videos cannot be embedded; public, unlisted and unknown can", () => {
  assert.equal(canEmbedVideo({ visibility: "private" }), false);
  assert.equal(canEmbedVideo({ visibility: "public" }), true);
  assert.equal(canEmbedVideo({ visibility: "unlisted" }), true);
  assert.equal(canEmbedVideo({ visibility: "unknown" }), true);
});
