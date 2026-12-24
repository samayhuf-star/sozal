import assert from "node:assert/strict";
import test from "node:test";

import { courseVideoUrl } from "@/lib/youtube/course-videos";
import { checkMetadata } from "@/lib/youtube/metadata-check";
import { coverWords, fitTags, fitTitle, keepLinks, relatedSearches, searchSeeds, YT_TAGS_MAX, youtubeChecklist } from "@/lib/youtube/metadata-rules";
import { previewSource } from "@/lib/youtube/preview-source";

test("every kind of video link gets the right player", () => {
  assert.deepEqual(previewSource("/api/media/file/abc"), { kind: "file", url: "/api/media/file/abc" });
  assert.equal(previewSource("https://www.youtube.com/shorts/TKZIzig3UOE")?.kind, "youtube");
  assert.equal(previewSource("https://youtu.be/TKZIzig3UOE")?.kind, "youtube");
  const drive = previewSource("https://drive.google.com/file/d/1QpSRQIccxRSvl9TcNk0_qJokCAecysNF/view?usp=drivesdk");
  assert.equal(drive?.kind === "drive" && drive.embedUrl, "https://drive.google.com/file/d/1QpSRQIccxRSvl9TcNk0_qJokCAecysNF/preview");
  assert.equal(previewSource("https://cdn.example.com/a.mp4")?.kind, "file");
  for (const bad of ["", null, "javascript:alert(1)", "//evil.example/x", "https://www.youtube.com/watch?v=no", "https://drive.google.com/drive/folders/x"]) assert.equal(previewSource(bad), null);
});

test("course episodes resolve to a playable link, unknown ones to null", () => {
  assert.equal(previewSource(courseVideoUrl("Pay-Per-Call Starter", 2))?.kind, "drive");
  for (let n = 1; n <= 22; n += 1) assert.ok(courseVideoUrl("Pay-Per-Call Starter", n), "episode " + n);
  for (let n = 1; n <= 8; n += 1) assert.ok(courseVideoUrl("Cold Email", n), "episode " + n);
  assert.equal(courseVideoUrl("Cold Email", 99), null);
  assert.equal(courseVideoUrl(null, 1), null);
});

test("titles and tags stay inside YouTube's limits", () => {
  const long = fitTitle("How to Stop Your Cold Emails <Landing> in Spam: SPF, DKIM, DMARC, Warmup, Sending Limits and Every Other Setting That Matters");
  assert.ok(long.length <= 100 && !/[<>]/.test(long) && !/[\s,:]$/.test(long));
  const tags = fitTags(Array.from({ length: 80 }, (_, i) => "cold email tip number " + i), 80);
  assert.ok(tags.reduce((total, tag) => total + tag.length + 3, -1) <= YT_TAGS_MAX);
  assert.deepEqual(fitTags(["#Cold Email", "cold email", "a", "SPF, DKIM"]), ["cold email", "spf dkim"]);
});

test("only searches about the video become tags", () => {
  const context = "Pay Per Call Explained: How a Phone Call Becomes a Payout";
  assert.deepEqual(relatedSearches(["pay per call", "pay per call affiliate marketing", "pay per view tonight", "phone call prank"], context), ["pay per call", "pay per call affiliate marketing"]);
  assert.ok(searchSeeds(context, "Pay-Per-Call Starter").includes("pay per call explained"));
});

test("a rewrite never loses a link", () => {
  const out = keepLinks("New text.", "Old.\nFull video: https://youtu.be/TKZIzig3UOE\nhttps://samay.cloud/courses");
  assert.match(out, /youtu\.be\/TKZIzig3UOE/);
  assert.match(out, /samay\.cloud\/courses/);
  assert.equal(keepLinks("See https://a.co/x.", "https://a.co/x"), "See https://a.co/x.");
});

const source = { title: "Cold Email Warmup", description: "Warm up a new inbox.", course: null, episode: null, searches: [], frameCount: 3, heard: false };
const reply = { title: "Cold Email Warmup: Keep New Inboxes Out of Spam", description: "Cold email warmup explained for a brand new inbox, and why it matters.", hashtags: ["ColdEmail"], tags: ["cold email warmup"], cover_text: "Stop landing in spam", best_frame: 1 };

test("AI text is checked before it is saved", () => {
  const good = checkMetadata(reply, source);
  assert.equal(good.bestFrame, 1);
  assert.equal(good.coverText, "Stop landing in spam");
  assert.throws(() => checkMetadata({ ...reply, title: "Cold Email Warmup: 97% Inbox Rate" }, source), /numbers/);
  assert.doesNotThrow(() => checkMetadata({ ...reply, title: "Cold Email Warmup in 14 Days" }, { ...source, heard: true }));
  assert.throws(() => checkMetadata({ ...reply, description: "Guaranteed results for every cold email you send." }, source), /promise/);
  assert.equal(checkMetadata({ ...reply, best_frame: 9 }, source).bestFrame, null);
});

test("the checklist says what is missing", () => {
  const empty = youtubeChecklist({ title: "Wallets", description: "", hashtags: [], tags: [], thumbnailUrl: null, customThumbnail: false, isShort: true, durationSec: 200 });
  assert.equal(empty.filter((check) => check.ok).length, 0);
  assert.equal(coverWords("Pay Per Call Explained: How a Phone Call Becomes a Payout"), "Pay Per Call Explained");
});
