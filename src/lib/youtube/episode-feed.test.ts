import assert from "node:assert/strict";
import test from "node:test";

import { buildEpisodeFeed } from "@/lib/youtube/episode-feed";

test("episode slots are parsed, sorted and day-keyed in Asia/Dhaka", () => {
  const feed = buildEpisodeFeed({ note: "Proposed", slots: [
    { day_index: 2, episode_name: "B", course_name: "C", episode_number: 2, duration: null, publish_datetime_bdt: "2026-12-22T18:00:00+06:00", publish_datetime_utc: "2026-12-22T12:00:00Z", status: "Queued", video_url: "javascript:x" },
    { day_index: 1, episode_name: "A", course_name: "C", episode_number: 1, duration: "3:05", publish_datetime_bdt: "2026-12-21T23:30:00+06:00", publish_datetime_utc: "2026-12-21T17:30:00Z", status: "Queued", video_url: "https://youtu.be/abcdefghijk", proposed: false },
    { episode_name: "bad date" },
  ] });
  assert.deepEqual(feed.slots.map((s) => s.episodeName), ["A", "B"]);
  assert.equal(feed.slots[0].publishDay, "2026-12-21");
  assert.equal(feed.slots[0].duration, "3:05");
  assert.equal(feed.slots[0].proposed, false);
  assert.equal(feed.slots[1].videoUrl, null);
  assert.equal(feed.slots[1].proposed, true);
  assert.deepEqual(feed.byStatus, [{ status: "Queued", count: 2 }]);
  assert.equal(buildEpisodeFeed({}).slots.length, 0);
});
