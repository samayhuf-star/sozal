import assert from "node:assert/strict";
import { test } from "node:test";

import { buildPublicVideos, parsePublicVideoPage, parseRssEntries } from "./public-videos";

function page(initialData: unknown) {
  return `<html><script>var ytInitialData = ${JSON.stringify(initialData)};</script></html>`;
}

const videosPage = page({
  contents: [
    {
      richItemRenderer: {
        content: {
          lockupViewModel: {
            contentId: "TKZIzig3UOE",
            contentImage: { thumbnailViewModel: { overlays: [{ thumbnailBottomOverlayViewModel: { badges: [{ thumbnailBadgeViewModel: { text: "6:22" } }] } }] } },
            metadata: { lockupMetadataViewModel: { title: { content: "How to build an app" }, metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: "1.2K views" } }, { text: { content: "3 weeks ago" } }] }] } } } },
          },
        },
      },
    },
    { videoRenderer: { videoId: "abcdefghijk", title: { runs: [{ text: "Old style" }] }, viewCountText: { simpleText: "2,345 views" }, publishedTimeText: { simpleText: "2 days ago" }, lengthText: { simpleText: "10:01" } } },
  ],
});

const shortsPage = page({
  contents: [
    { richItemRenderer: { content: { shortsLockupViewModel: { accessibilityText: "Get 500 Free B2B Leads, with commas, 5 views - play Short", onTap: { innertubeCommand: { reelWatchEndpoint: { videoId: "43GMU03XapU" } } } } } } },
  ],
});

test("parses lockup and legacy video renderers from a /videos page", () => {
  const items = parsePublicVideoPage(videosPage, false);
  assert.equal(items.length, 2);
  assert.deepEqual(items[0], { id: "TKZIzig3UOE", title: "How to build an app", views: 1200, isShort: false, durationText: "6:22", postedText: "3 weeks ago" });
  assert.equal(items[1].views, 2345);
  assert.equal(items[1].title, "Old style");
});

test("parses Shorts titles and views from accessibility text", () => {
  const items = parsePublicVideoPage(shortsPage, true);
  assert.deepEqual(items, [{ id: "43GMU03XapU", title: "Get 500 Free B2B Leads, with commas", views: 5, isShort: true, durationText: null, postedText: null }]);
});

test("returns nothing for pages without ytInitialData", () => {
  assert.deepEqual(parsePublicVideoPage("<html></html>", false), []);
});

test("parses RSS entries and merges everything into channel videos without inventing owner-only numbers", () => {
  const xml = `<feed><entry><yt:videoId>TKZIzig3UOE</yt:videoId><title>How to build an app &amp; ship</title><published>2026-12-01T10:00:00+00:00</published><media:group><media:community><media:statistics views="1500"/></media:community></media:group></entry></feed>`;
  const rss = parseRssEntries(xml);
  assert.deepEqual(rss, [{ id: "TKZIzig3UOE", title: "How to build an app & ship", publishedAt: "2026-12-01T10:00:00.000Z", views: 1500 }]);
  const videos = buildPublicVideos({ videos: parsePublicVideoPage(videosPage, false), shorts: parsePublicVideoPage(shortsPage, true), rss });
  assert.equal(videos.length, 3);
  const first = videos.find((video) => video.id === "TKZIzig3UOE")!;
  assert.equal(first.views, 1500);
  assert.equal(first.postedAt, "2026-12-01T10:00:00.000Z");
  assert.equal(first.isShort, false);
  assert.equal(first.likes, 0);
  const short = videos.find((video) => video.id === "43GMU03XapU")!;
  assert.equal(short.isShort, true);
  assert.equal(short.url, "https://www.youtube.com/shorts/43GMU03XapU");
  assert.equal(short.visibility, "public");
});
