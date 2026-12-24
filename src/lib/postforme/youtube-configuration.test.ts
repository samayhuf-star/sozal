import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

// "server-only" throws outside Next.js; this file only needs a pure function from a server module.
const require = createRequire(import.meta.url);
require.cache[require.resolve("server-only")] = { exports: {} } as NodeJS.Module;

test("tags and the thumbnail are sent to YouTube with the title", async () => {
  const { youtubeConfiguration } = await import("@/lib/postforme/live");
  assert.deepEqual(youtubeConfiguration({ title: "T", mediaUrls: ["https://x/v.mp4"], youtube: { tags: ["cold email"], thumbnailUrl: "https://x/t.jpg" } }), {
    title: "T",
    privacy_status: "public",
    tags: ["cold email"],
    media: [{ url: "https://x/v.mp4", thumbnail_url: "https://x/t.jpg" }],
  });
  assert.deepEqual(youtubeConfiguration({ title: "T", mediaUrls: ["v"] }), { title: "T", privacy_status: "public" });
  assert.equal(youtubeConfiguration({ title: null, mediaUrls: ["v"] }), null);
});
