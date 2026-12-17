import assert from "node:assert/strict";
import test from "node:test";

import { badgeAriaLabel, badgeShortLabel, groupBadgeTargets, targetStatusInfo } from "./platform-badge";

test("short labels cover every network", () => {
  for (const id of ["X", "LINKEDIN", "INSTAGRAM", "FACEBOOK", "YOUTUBE", "THREADS", "PINTEREST", "TIKTOK", "BLUESKY", "QUORA"]) {
    assert.ok(badgeShortLabel(id).length > 0 && badgeShortLabel(id).length <= 9, id);
  }
  assert.equal(badgeShortLabel("MASTODON"), "Mastodon");
});

test("aria label names the network and the status", () => {
  assert.equal(badgeAriaLabel("INSTAGRAM", "SCHEDULED"), "Instagram: scheduled");
  assert.equal(badgeAriaLabel("X"), "X");
  assert.equal(targetStatusInfo("nope").text, "no status");
});

test("grouping keeps the most urgent status per network", () => {
  const grouped = groupBadgeTargets([
    { platform: "INSTAGRAM", status: "PUBLISHED" },
    { platform: "INSTAGRAM", status: "FAILED" },
    { platform: "X", status: "SCHEDULED" },
  ]);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].status, "FAILED");
  assert.equal(grouped[0].count, 2);
});
