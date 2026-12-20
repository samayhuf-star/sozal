import assert from "node:assert/strict";
import test from "node:test";

import { applyOverrides, feedSlotKey, isAgenticAiEpisode, joinCaption, mayPublish, nextDecision, parseBdtLocal, parseKey, partitionForGate, rescheduleDelta, splitCaption, toBdtLocal } from "@/lib/youtube/approval";
import { buildEpisodeFeed } from "@/lib/youtube/episode-feed";

const slot = (course: string, n: number, name = "Episode " + n) => ({ day_index: n, episode_name: name, course_name: course, episode_number: n, duration: null, publish_datetime_bdt: "2026-12-2" + n + "T18:00:00+06:00", publish_datetime_utc: "2026-12-2" + n + "T12:00:00Z", status: "Queued" });

test("Agentic AI episodes are removed from the feed server-side", () => {
  const feed = buildEpisodeFeed({ slots: [slot("Agentic AI", 1, "What Agentic AI Is"), slot("Pay-Per-Call Starter", 2), slot("Agentic AI", 3), slot("Pay-Per-Call Starter", 4, "An episode about Agentic AI workflows")] });
  assert.deepEqual(feed.slots.map((s) => s.courseName), ["Pay-Per-Call Starter"]);
  assert.equal(feed.removedAgenticAi, 3);
  assert.equal(isAgenticAiEpisode({ courseName: "Agentic AI", episodeName: "x" }), true);
  assert.equal(isAgenticAiEpisode({ courseName: "SEO", episodeName: "y" }), false);
});

test("the approval gate defaults to PENDING and only APPROVED may publish", () => {
  assert.equal(mayPublish(undefined), false);
  assert.equal(mayPublish("PENDING"), false);
  assert.equal(mayPublish("REMOVED"), false);
  assert.equal(mayPublish("APPROVED"), true);
  assert.equal(nextDecision("PENDING", "approve"), "APPROVED");
  assert.equal(nextDecision("APPROVED", "remove"), "REMOVED");
  assert.equal(nextDecision("REMOVED", "reset"), "PENDING");
  assert.equal(nextDecision("REMOVED", "approve"), "APPROVED");
});

test("an unapproved post holds only its YouTube targets", () => {
  const targets = [{ id: "a", platform: "YOUTUBE" }, { id: "b", platform: "TIKTOK" }, { id: "c", platform: "X" }];
  const held = partitionForGate(targets, false);
  assert.deepEqual(held.held.map((t) => t.id), ["a"]);
  assert.deepEqual(held.allowed.map((t) => t.id), ["b", "c"]);
  assert.deepEqual(partitionForGate(targets, true).held, []);
  assert.deepEqual(partitionForGate([{ id: "x", platform: "X" }], false).held, []);
});

test("keys are stable and parseable", () => {
  const key = feedSlotKey({ courseName: "Pay-Per-Call Starter", episodeNumber: 7, dayIndex: 9 });
  assert.equal(key, "feed:pay-per-call-starter:7");
  assert.deepEqual(parseKey(key), { kind: "feed", id: "pay-per-call-starter:7" });
  assert.deepEqual(parseKey("post:abc123"), { kind: "post", id: "abc123" });
  assert.equal(parseKey("nope:1"), null);
});

test("bulk reschedule keeps daily spacing; times are BDT", () => {
  const day = 86_400_000;
  const t0 = Date.parse("2026-12-21T12:00:00Z");
  assert.equal(rescheduleDelta([t0, t0 + day, t0 + 2 * day], { mode: "shift", days: 7 }), 7 * day);
  const target = parseBdtLocal("2027-02-01T18:00")!;
  assert.equal(target.toISOString(), "2027-02-01T12:00:00.000Z");
  assert.equal(rescheduleDelta([t0 + day, t0], { mode: "set", at: target }), target.getTime() - t0);
  assert.equal(rescheduleDelta([], { mode: "shift", days: 1 }), null);
  assert.equal(parseBdtLocal("garbage"), null);
  assert.equal(toBdtLocal("2027-02-01T12:00:00Z"), "2027-02-01T18:00");
});

test("edit overrides replace title, description, hashtags, thumbnail and time", () => {
  const base = { title: "Episode 2 (title pending)", description: "", hashtags: [] as string[], thumbnailUrl: null as string | null, publishAt: "2026-12-22T12:00:00.000Z" };
  const same = applyOverrides(base, {});
  assert.equal(same.edited, false);
  const edited = applyOverrides(base, { title: " Real title ", description: "Body", hashtags: ["seo"], thumbnailUrl: "https://x.test/t.jpg", publishAt: "2026-12-30T12:00:00.000Z" });
  assert.equal(edited.title, "Real title");
  assert.equal(edited.description, "Body");
  assert.deepEqual(edited.hashtags, ["seo"]);
  assert.equal(edited.thumbnailUrl, "https://x.test/t.jpg");
  assert.equal(edited.customThumbnail, true);
  assert.equal(edited.publishAt, "2026-12-30T12:00:00.000Z");
  assert.equal(edited.edited, true);
});

test("captions split into body and hashtags and join back", () => {
  const caption = "Hook line\nSecond line #inline\n\n#seo #AI #seo";
  const { body, hashtags } = splitCaption(caption);
  assert.equal(body, "Hook line\nSecond line #inline");
  assert.deepEqual(hashtags, ["inline", "seo", "AI"]);
  assert.equal(joinCaption(body, ["seo", "ai"]), "Hook line\nSecond line #inline\n\n#seo #ai");
  assert.equal(joinCaption("Only body", []), "Only body");
});
