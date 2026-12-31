import assert from "node:assert/strict";
import { test } from "node:test";

import {
  countBy,
  EMPTY_FILTERS,
  fallbackInsights,
  filterVideos,
  normalizeFeedRows,
  parseChannelAbout,
  parseCount,
  parsePlaylists,
  parseRssViews,
  sanitizeInsights,
  sortVideos,
  videosToCsv,
  type ChannelVideo,
} from "./channel-core";

function video(partial: Partial<ChannelVideo> & { id: string }): ChannelVideo {
  return {
    title: partial.id,
    caption: "",
    thumbnail: "",
    url: `https://www.youtube.com/watch?v=${partial.id}`,
    studioUrl: `https://studio.youtube.com/video/${partial.id}/edit`,
    postedAt: "2025-01-01T00:00:00Z",
    views: 0,
    likes: 0,
    comments: 0,
    shares: 0,
    estimatedMinutesWatched: 0,
    averageViewDuration: 0,
    averageViewPercentage: 0,
    subscribersGained: 0,
    subscribersLost: 0,
    videosAddedToPlaylists: 0,
    isShort: false,
    durationSec: null,
    formKnown: false,
    visibility: "public",
    ...partial,
  };
}

const sample = [
  video({ id: "a", title: "Learn React Fast", views: 10, visibility: "public" }),
  video({ id: "b", title: "Next.js tips", views: 600, visibility: "unlisted", isShort: true }),
  video({ id: "c", title: "Private draft", views: 75, visibility: "private" }),
  video({ id: "d", title: "React Shorts", views: 2000, visibility: "public", isShort: true }),
];

test("filters by views less than and greater than", () => {
  assert.deepEqual(filterVideos(sample, { ...EMPTY_FILTERS, viewsLt: 100 }).map((v) => v.id), ["a", "c"]);
  assert.deepEqual(filterVideos(sample, { ...EMPTY_FILTERS, viewsGt: 500 }).map((v) => v.id), ["b", "d"]);
  assert.deepEqual(filterVideos(sample, { ...EMPTY_FILTERS, viewsGt: 50, viewsLt: 700 }).map((v) => v.id), ["b", "c"]);
});

test("filters by visibility, type and title search", () => {
  assert.deepEqual(filterVideos(sample, { ...EMPTY_FILTERS, visibility: "unlisted" }).map((v) => v.id), ["b"]);
  assert.deepEqual(filterVideos(sample, { ...EMPTY_FILTERS, type: "short" }).map((v) => v.id), ["b", "d"]);
  assert.deepEqual(filterVideos(sample, { ...EMPTY_FILTERS, type: "video" }).map((v) => v.id), ["a", "c"]);
  assert.deepEqual(filterVideos(sample, { ...EMPTY_FILTERS, search: " REACT " }).map((v) => v.id), ["a", "d"]);
});

test("counts and sorting", () => {
  assert.deepEqual(countBy(sample), { all: 4, public: 2, unlisted: 1, private: 1, shorts: 2, videos: 2 });
  assert.deepEqual(sortVideos(sample, "views-desc").map((v) => v.id), ["d", "b", "c", "a"]);
  assert.deepEqual(sortVideos(sample, "views-asc").map((v) => v.id), ["a", "c", "b", "d"]);
});

test("CSV export quotes cells and neutralises formulas", () => {
  const csv = videosToCsv([video({ id: "x", title: 'He said "hi", ok', views: 5 }), video({ id: "y", title: "=SUM(A1)", isShort: true, durationSec: 18 })]);
  const lines = csv.split("\r\n");
  assert.equal(lines[0], "Video ID,Title,Type,Duration (seconds),Visibility,Published,Views,Likes,Comments,Shares,Watch URL,Studio URL");
  assert.equal(lines[1], 'x,"He said ""hi"", ok",Video,,public,2025-01-01T00:00:00Z,5,0,0,0,https://www.youtube.com/watch?v=x,https://studio.youtube.com/video/x/edit');
  assert.ok(lines[2].startsWith("y,'=SUM(A1),Short,18,public,"));
});

test("normalizes feed rows, de-dupes and detects Shorts", () => {
  const rows = [
    { platform_post_id: "v1", caption: "Hello #Shorts", platform_data: { title: "" }, metrics: { views: "12", likes: 3, comments: 1 }, posted_at: "2025-02-02T00:00:00Z" },
    { platform_post_id: "v1", caption: "duplicate" },
    { platform_post_id: "v2", platform_data: { title: "Long one" }, media: [{ thumbnail_url: "https://t/x.jpg" }], platform_url: "https://www.youtube.com/shorts/v2" },
    { caption: "no id" },
  ];
  const out = normalizeFeedRows(rows, { visibility: new Map([["v1", "private" as const]]) });
  assert.equal(out.length, 2);
  assert.equal(out[0].title, "Hello #Shorts");
  assert.equal(out[0].views, 12);
  assert.equal(out[0].isShort, true);
  assert.equal(out[0].visibility, "private");
  assert.equal(out[0].thumbnail, "https://i.ytimg.com/vi/v1/hqdefault.jpg");
  assert.equal(out[1].isShort, true);
  assert.equal(out[1].thumbnail, "https://t/x.jpg");
  assert.equal(out[1].visibility, "unknown");
  assert.equal(out[1].studioUrl, "https://studio.youtube.com/video/v2/edit");
});

test("parses public counts, about page, playlists and RSS", () => {
  assert.equal(parseCount("1.2K subscribers"), 1200);
  assert.equal(parseCount("12,345 views"), 12345);
  assert.equal(parseCount("2.5M"), 2500000);
  assert.equal(parseCount(null), null);
  const about = parseChannelAbout('<meta property="og:title" content="Build With Samay"><meta property="og:image" content="https://yt3.ggpht.com/a"> "canonicalBaseUrl":"/@buildwithsamay" "subscriberCountText":{"simpleText":"1.5K subscribers"} "viewCountText":"3,456 views" "videoCountText":"268 videos"');
  assert.equal(about.channelName, "Build With Samay");
  assert.equal(about.handle, "@buildwithsamay");
  assert.equal(about.subscribers, 1500);
  assert.equal(about.publicViews, 3456);
  assert.equal(about.publicVideoCount, 268);
  const data = { contents: [{ gridPlaylistRenderer: { playlistId: "PL1", title: { runs: [{ text: "Series" }] }, thumbnail: { thumbnails: [{ url: "https://i.ytimg.com/vi/z/a.jpg" }] }, videoCountShortText: { simpleText: "7" } } }] };
  const playlists = parsePlaylists(`<script>var ytInitialData = ${JSON.stringify(data)};</script>`);
  assert.equal(playlists.length, 1);
  assert.equal(playlists[0].title, "Series");
  assert.equal(playlists[0].videoCount, 7);
  assert.equal(parseRssViews('<media:statistics views="10"/><media:statistics views="5"/>'), 15);
});

test("fallback and AI insight shaping", () => {
  const insights = fallbackInsights([...sample, video({ id: "e", views: 1 }), video({ id: "f", views: 2 })]);
  assert.equal(insights.doingGood[0].videoId, "d");
  assert.ok(insights.nextSteps.length > 0);
  assert.equal(fallbackInsights([]).doingGood.length, 0);
  const cleaned = sanitizeInsights(
    { summary: "ok", doingGood: [{ title: "t", reason: "r", videoId: "nope" }], doingBad: [], nextSteps: [{ action: "a", impact: "i", priority: "URGENT" }] },
    new Set(["a"]),
  );
  assert.ok(cleaned);
  assert.equal(cleaned.doingGood[0].videoId, undefined);
  assert.equal(cleaned.nextSteps[0].priority, "medium");
  assert.equal(sanitizeInsights({ nope: true }, new Set()), null);
});

import { pickYoutubeWorkspaceId } from "./channel-core";

test("pickYoutubeWorkspaceId: single id, empty, none connected", () => {
  assert.equal(pickYoutubeWorkspaceId(["a"], [{ workspaceId: "b", health: "HEALTHY", connectedAt: 1 }]), "a");
  assert.equal(pickYoutubeWorkspaceId([], []), null);
  assert.equal(pickYoutubeWorkspaceId(["a", "b"], []), "a");
});

test("pickYoutubeWorkspaceId: finds the brand with YouTube, prefers healthy then newest", () => {
  assert.equal(pickYoutubeWorkspaceId(["a", "b", "c"], [{ workspaceId: "c", health: "HEALTHY", connectedAt: 5 }]), "c");
  assert.equal(
    pickYoutubeWorkspaceId(["a", "b", "c"], [
      { workspaceId: "a", health: "NEEDS_RECONNECT", connectedAt: 9 },
      { workspaceId: "b", health: "HEALTHY", connectedAt: 1 },
      { workspaceId: "c", health: "HEALTHY", connectedAt: 3 },
    ]),
    "c",
  );
  assert.equal(pickYoutubeWorkspaceId(["a", "b"], [{ workspaceId: "z", health: "HEALTHY", connectedAt: 1 }]), "a");
});
