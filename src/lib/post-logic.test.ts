import assert from "node:assert/strict";
import { test } from "node:test";

import { effectiveDate, effectiveDateWhere, isUpcoming } from "./post-dates";
import { facebookPostId, sameStoredPost, youtubeVideoId } from "./post-match";
import { aggregateViewsLabel, targetViewsLabelKind, viewsLabelKind } from "./views-label";

const now = new Date("2026-12-17T12:00:00Z");
const d = (s: string) => new Date(s);

test("published posts use publishedAt, not a future scheduledAt", () => {
  const post = { status: "PUBLISHED", publishedAt: d("2026-12-04T10:00:00Z"), scheduledAt: d("2027-01-02T10:00:00Z") };
  assert.deepEqual(effectiveDate(post, now), d("2026-12-04T10:00:00Z"));
});

test("published without publishedAt falls back to a past scheduledAt, else updatedAt", () => {
  assert.deepEqual(effectiveDate({ status: "PUBLISHED", publishedAt: null, scheduledAt: d("2026-12-10T00:00:00Z") }, now), d("2026-12-10T00:00:00Z"));
  assert.deepEqual(
    effectiveDate({ status: "PUBLISHED", publishedAt: null, scheduledAt: d("2027-01-02T00:00:00Z"), updatedAt: d("2026-12-05T00:00:00Z") }, now),
    d("2026-12-05T00:00:00Z"),
  );
});

test("unpublished posts sit on scheduledAt, undated ones on createdAt", () => {
  assert.deepEqual(effectiveDate({ status: "SCHEDULED", publishedAt: null, scheduledAt: d("2026-12-20T00:00:00Z") }, now), d("2026-12-20T00:00:00Z"));
  assert.deepEqual(effectiveDate({ status: "DRAFT", publishedAt: null, scheduledAt: null, createdAt: d("2026-12-01T00:00:00Z") }, now), d("2026-12-01T00:00:00Z"));
});

test("effectiveDateWhere builds one branch per rule", () => {
  assert.equal(effectiveDateWhere(d("2026-12-01T00:00:00Z"), d("2027-01-01T00:00:00Z"), now).OR.length, 5);
});

test("Next 30 days counts only queued future items", () => {
  const horizon = d("2027-01-16T12:00:00Z");
  const future = d("2026-12-30T00:00:00Z");
  assert.equal(isUpcoming({ status: "SCHEDULED", publishedAt: null, scheduledAt: future }, now, horizon), true);
  assert.equal(isUpcoming({ status: "PUBLISHING", publishedAt: null, scheduledAt: future }, now, horizon), true);
  assert.equal(isUpcoming({ status: "PUBLISHED", publishedAt: d("2026-12-04T00:00:00Z"), scheduledAt: future }, now, horizon), false);
  assert.equal(isUpcoming({ status: "DRAFT", publishedAt: null, scheduledAt: future }, now, horizon), false);
  assert.equal(isUpcoming({ status: "FAILED", publishedAt: null, scheduledAt: future }, now, horizon), false);
  assert.equal(isUpcoming({ status: "SCHEDULED", publishedAt: null, scheduledAt: d("2026-12-01T00:00:00Z") }, now, horizon), false);
});

test("Facebook /videos/<id> matches the feed's /reel/<id>", () => {
  const stored = "https://www.facebook.com/BuildWithSamay/videos/1234567890123456/";
  const feed = "https://www.facebook.com/reel/1234567890123456";
  assert.equal(facebookPostId(stored), "1234567890123456");
  assert.equal(facebookPostId(feed), "1234567890123456");
  assert.equal(sameStoredPost(stored, feed), true);
  assert.equal(sameStoredPost(feed, stored), true);
});

test("other Facebook url forms and non-matches", () => {
  assert.equal(facebookPostId("https://www.facebook.com/watch/?v=987654321012"), "987654321012");
  assert.equal(facebookPostId("https://facebook.com/permalink.php?story_fbid=555555555555&id=100000000001"), "555555555555");
  assert.equal(sameStoredPost("https://www.facebook.com/a/videos/111111111111", "https://www.facebook.com/reel/222222222222"), false);
  assert.equal(facebookPostId("https://www.linkedin.com/feed/update/urn:li:share:7000000000000000000"), null);
});

test("plain url matching still works with tracking noise", () => {
  assert.equal(sameStoredPost("https://www.instagram.com/reel/ABC123/?igsh=x", "http://instagram.com/reel/abc123"), true);
  assert.equal(sameStoredPost(null, "https://x.com/a/status/1"), false);
});

test("YouTube /watch?v=<id> URLs are matched per video, not all as youtube.com/watch", () => {
  assert.equal(youtubeVideoId("https://www.youtube.com/watch?v=KhmI1538AlM"), "KhmI1538AlM");
  assert.equal(youtubeVideoId("https://youtu.be/KhmI1538AlM?t=3"), "KhmI1538AlM");
  assert.equal(youtubeVideoId("https://www.youtube.com/shorts/KhmI1538AlM"), "KhmI1538AlM");
  assert.equal(youtubeVideoId("https://www.youtube.com/@BuildWithSamay"), null);
  assert.equal(sameStoredPost("https://www.youtube.com/watch?v=KhmI1538AlM", "https://www.youtube.com/watch?v=qB0mjtK37Hw"), false);
  assert.equal(sameStoredPost("https://www.youtube.com/watch?v=KhmI1538AlM", "https://youtube.com/watch?v=KhmI1538AlM&feature=share"), true);
  assert.equal(sameStoredPost("https://www.youtube.com/watch?v=KhmI1538AlM", "https://youtu.be/KhmI1538AlM"), true);
  assert.equal(sameStoredPost("https://www.youtube.com/watch?v=KhmI1538AlM", "https://www.youtube.com/watch?v=khmi1538alm"), false);
});

test("views labels are distinct", () => {
  const base = { views: null, hasReading: true, readFailed: false, postsInWindow: 3 };
  assert.equal(viewsLabelKind({ ...base, postsInWindow: 0 }), "no_posts");
  assert.equal(viewsLabelKind(base), "not_shared");
  assert.equal(viewsLabelKind({ ...base, hasReading: false, readFailed: true }), "sync_failed");
  assert.equal(viewsLabelKind({ ...base, hasReading: false }), "not_synced");
  assert.equal(viewsLabelKind({ ...base, views: 0 }), "value");
  assert.equal(aggregateViewsLabel(["no_posts", "not_shared", "sync_failed"]), "not_shared");
  assert.equal(aggregateViewsLabel(["no_posts"]), "no_posts");
  assert.equal(targetViewsLabelKind({ views: null, metricsSyncedAt: null }), "not_synced");
  assert.equal(targetViewsLabelKind({ views: null, metricsSyncedAt: new Date() }), "not_shared");
});
