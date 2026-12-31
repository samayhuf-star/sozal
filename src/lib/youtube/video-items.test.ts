import assert from "node:assert/strict";
import test from "node:test";

import { formatDuration, formTag, parseIsoDuration, videoForm, watchHtmlSeconds } from "@/lib/youtube/video-form";
import { feedItem, postItem, type DecisionView } from "@/lib/youtube/video-items";
import { scoreVideoPost } from "@/lib/youtube/post-score";
import type { EpisodeSlot } from "@/lib/youtube/episode-feed";

const slot: EpisodeSlot = { dayIndex: 2, episodeName: "Episode 2 (title pending)", courseName: "Pay-Per-Call Starter", episodeNumber: 2, duration: null, publishAtBdt: "2026-12-22T18:00:00+06:00", publishAtUtc: "2026-12-22T12:00:00.000Z", publishDay: "2026-12-22", status: "Queued", sourceStatus: "rendered", videoUrl: null, proposed: true, thumbnailUrl: null };

test("feed videos default to Pending with no invented copy", () => {
  const item = feedItem(slot);
  assert.equal(item.decision, "PENDING");
  assert.equal(item.description, "");
  assert.deepEqual(item.hashtags, []);
  assert.equal(item.thumbnailUrl, null);
  assert.equal(item.edited, false);
  assert.equal(item.publishAtLocal, "2026-12-22T18:00");
});

test("saved edits override the feed and change the score at once", () => {
  const row: DecisionView = { decision: "APPROVED", titleOverride: "Why Pay Per Call Beats Ads: 3 Numbers", descriptionOverride: "Learn how to price calls.\n- Step 1\n- Step 2\nWatch: https://example.com", hashtagsOverride: "paypercall leadgen ads", thumbnailUrlOverride: "https://x.test/t.png", publishAtOverride: "2027-01-05T12:00:00.000Z", previousScheduledAt: null, decidedAt: "2026-12-20T14:00:00.000Z" };
  const before = feedItem(slot);
  const after = feedItem(slot, row);
  assert.equal(after.decision, "APPROVED");
  assert.equal(after.title, "Why Pay Per Call Beats Ads: 3 Numbers");
  assert.deepEqual(after.hashtags, ["paypercall", "leadgen", "ads"]);
  assert.equal(after.customThumbnail, true);
  assert.equal(after.publishAt, "2027-01-05T12:00:00.000Z");
  assert.equal(after.edited, true);
  const score = (item: typeof before) => scoreVideoPost({ title: item.title, description: item.description, hashtags: item.hashtags, thumbnailUrl: item.thumbnailUrl, customThumbnail: item.customThumbnail, course: item.course }).overall;
  assert.ok(score(after) > score(before));
});

test("Sozal posts show their real caption split into text and hashtags, and a same-origin video URL", () => {
  const item = postItem({ id: "p1", title: "Cold Email: Scratch to Expert Setup", episode: "Land in Primary Inbox", caption: "x", description: "Land in Primary Inbox\nSet up SPF.\n\n#coldemail #spf", hashtags: ["coldemail", "spf"], fullVideo: null, status: "SCHEDULED", scheduledAt: "2026-12-23T00:00:00.000Z", timezone: "Asia/Dhaka", createdAt: "2026-12-01T00:00:00.000Z", media: [{ id: "ks9m_bws_d13", kind: "VIDEO", filename: "bws-d13-loop.mp4", contentType: "video/mp4", sizeBytes: 1, status: "ready", url: "https://sozal.pro/api/media/file/ks9m_bws_d13", durationSec: 20, resolution: "1080x1080", thumbnailUrl: "/api/channel/youtube/schedule-thumb/ks9m_bws_d13" }], targets: [{ account: "Build with Samay", accountId: "acct1", status: "PENDING", connected: true }], publishVisibility: "public", repeats: [], brand: "Build with Samay" });
  assert.equal(item.key, "post:p1");
  assert.equal(item.videoUrl, "/api/media/file/ks9m_bws_d13");
  assert.deepEqual(item.hashtags, ["coldemail", "spf"]);
  assert.equal(item.description, "Land in Primary Inbox\nSet up SPF.");
  assert.equal(item.duration, "0:20");
  assert.equal(item.decision, "PENDING");
});

test("each video lands on the right YouTube Schedule tab", () => {
  assert.equal(feedItem(slot).form, "long");
  assert.equal(videoForm("1080x1920", 18), "short");
  assert.equal(videoForm("1080x1080", 20), "short");
  assert.equal(videoForm("1080x1920", 240), "long");
  assert.equal(videoForm("1920x1080", 60), "long");
  assert.equal(videoForm(null, null), "short");
});

test("lengths are read and written the way YouTube shows them", () => {
  assert.deepEqual([18, 60, 754, 3725, 0, null].map(formatDuration), ["0:18", "1:00", "12:34", "1:02:05", null, null]);
  assert.deepEqual(["PT18S", "PT12M34S", "PT1H2M5S", "P0D", "x", null].map(parseIsoDuration), [18, 754, 3725, null, null, null]);
  assert.equal(watchHtmlSeconds('{"videoDetails":{"lengthSeconds":"381"}}'), 381);
  assert.equal(watchHtmlSeconds("<html></html>"), null);
});

test("a video is only tagged when its type is known", () => {
  assert.equal(formTag({ isShort: true, durationSec: null, formKnown: false }), "Short");
  assert.equal(formTag({ isShort: false, durationSec: 381, formKnown: true }), "Long");
  assert.equal(formTag({ isShort: false, durationSec: 12, formKnown: true }), "Video");
  assert.equal(formTag({ isShort: false, durationSec: null, formKnown: false }), null);
});
