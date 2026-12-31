import assert from "node:assert/strict";
import test from "node:test";

import { buildTrends, channelMetrics, formatPercent, trend, type ChannelMetrics } from "@/lib/youtube/channel-trend";

const source = { kind: "oauth" as const, feedComplete: true, videos: [{ visibility: "public", formKnown: true }, { visibility: "private", formKnown: false }], channel: { subscribers: 5240, publicViews: 22627 }, kpis: { totalVideos: 274, totalLikes: 4315, totalComments: 63, shortsCount: 64, playlistCount: 7 } };

test("a full sync gives every number", () => {
  assert.deepEqual(channelMetrics(source), { subscribers: 5240, totalViews: 22627, totalVideos: 274, shorts: 64, playlists: 7, engagement: 4378 });
});

test("a partial sync never looks like a drop", () => {
  const partial = channelMetrics({ ...source, feedComplete: false, channel: { subscribers: null, publicViews: null }, kpis: { ...source.kpis, playlistCount: 0 } });
  assert.deepEqual(Object.values(partial), [null, null, null, null, null, null]);
  assert.equal(channelMetrics({ ...source, kind: "public" }).totalVideos, null);
});

test("change and percent go up, down, stay flat, and skip a percent from zero", () => {
  assert.deepEqual(trend(110, 100), { change: 10, percent: 10 });
  assert.deepEqual(trend(90, 100), { change: -10, percent: -10 });
  assert.deepEqual(trend(0, 0), { change: 0, percent: 0 });
  assert.deepEqual(trend(3, 0), { change: 3, percent: null });
  assert.equal(trend(null, 5), null);
});

test("trends say which day they compare with", () => {
  const now: ChannelMetrics = channelMetrics(source);
  const earlier = { ...now, subscribers: 5230 };
  assert.equal(buildTrends(now, null, "2026-12-30").since, null);
  const day = buildTrends(now, { day: "2026-12-30", metrics: earlier }, "2026-12-30");
  assert.equal(day.isYesterday, true);
  assert.equal(day.changes.subscribers?.change, 10);
  assert.equal(buildTrends(now, { day: "2026-12-28", metrics: earlier }, "2026-12-30").isYesterday, false);
});

test("percent text", () => {
  assert.deepEqual([0.04, 0.19, -2.35, 12.4, 0].map(formatPercent), ["<0.1%", "0.2%", "2.4%", "12%", "0%"]);
});

test("the Shorts count is not compared while video types are still being confirmed", () => {
  assert.equal(channelMetrics({ ...source, videos: [{ visibility: "public", formKnown: false }] }).shorts, null);
});
