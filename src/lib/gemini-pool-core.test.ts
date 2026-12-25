import assert from "node:assert/strict";
import { test } from "node:test";

import {
  classifyGeminiFailure,
  isModelScopedQuota,
  isQuotaPause,
  exhaustedUntilFor,
  keyStatus,
  maskGeminiKey,
  nextQuotaReset,
  orderedUsable,
  quotaDay,
  usagePercent,
  type PoolRow,
} from "./gemini-pool-core";

const base = (over: Partial<PoolRow> = {}): PoolRow => ({
  id: "a", position: 0, enabled: true, usageDate: "2026-12-24", requestsToday: 0, tokensToday: 0, errorsToday: 0, dailyLimit: 1500, exhaustedUntil: null, ...over,
});
// 2026-12-24 20:00 UTC = 12:00 PST
const now = new Date("2026-12-24T20:00:00Z");

test("quota day is the Pacific calendar day", () => {
  assert.equal(quotaDay(new Date("2026-12-25T07:30:00Z")), "2026-12-24");
  assert.equal(quotaDay(new Date("2026-12-25T08:30:00Z")), "2026-12-25");
});

test("next quota reset is next midnight Pacific (PST and PDT)", () => {
  assert.equal(nextQuotaReset(now).toISOString(), "2026-12-25T08:00:00.000Z");
  assert.equal(nextQuotaReset(new Date("2026-07-01T12:00:00Z")).toISOString(), "2026-07-02T07:00:00.000Z");
  // spring-forward day 2027-03-14
  assert.equal(nextQuotaReset(new Date("2027-03-14T12:00:00Z")).toISOString(), "2027-03-15T07:00:00.000Z");
});

test("usage percent from requests / daily limit", () => {
  assert.equal(usagePercent(base({ requestsToday: 0 }), now), 0);
  assert.equal(usagePercent(base({ requestsToday: 750 }), now), 50);
  assert.equal(usagePercent(base({ requestsToday: 1500 }), now), 100);
  assert.equal(usagePercent(base({ requestsToday: 2000 }), now), 100);
});

test("exhausted key shows 100% until cooldown ends", () => {
  assert.equal(usagePercent(base({ requestsToday: 10, exhaustedUntil: new Date(now.getTime() + 60_000) }), now), 100);
  assert.equal(usagePercent(base({ requestsToday: 10, exhaustedUntil: new Date(now.getTime() - 60_000) }), now), 1);
});

test("quota rollover resets counters when the stored day is older", () => {
  const nextDay = new Date("2026-12-25T09:00:00Z");
  assert.equal(usagePercent(base({ requestsToday: 1400 }), nextDay), 0);
  const rows = [base({ requestsToday: 1500 })];
  assert.equal(orderedUsable(rows, now).length, 0);
  assert.equal(orderedUsable(rows, nextDay).length, 1);
});

test("failover order: first enabled, non-exhausted key by position", () => {
  const rows = [
    base({ id: "k3", position: 2 }),
    base({ id: "k1", position: 0, exhaustedUntil: new Date(now.getTime() + 3_600_000) }),
    base({ id: "k2", position: 1 }),
    base({ id: "k4", position: 3, enabled: false }),
  ];
  assert.deepEqual(orderedUsable(rows, now).map((r) => r.id), ["k2", "k3"]);
  const active = orderedUsable(rows, now)[0].id;
  assert.equal(keyStatus(rows[1], active, now), "exhausted");
  assert.equal(keyStatus(rows[2], active, now), "active");
  assert.equal(keyStatus(rows[0], active, now), "standby");
  assert.equal(keyStatus(rows[3], active, now), "disabled");
});

test("all keys exhausted => none usable", () => {
  const until = new Date(now.getTime() + 1000);
  assert.equal(orderedUsable([base({ id: "1", exhaustedUntil: until }), base({ id: "2", position: 1, exhaustedUntil: until })], now).length, 0);
});

test("failure classification and cooldowns", () => {
  assert.equal(classifyGeminiFailure(429, '{"error":{"status":"RESOURCE_EXHAUSTED","details":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}}'), "daily");
  assert.equal(classifyGeminiFailure(429, '{"error":{"status":"RESOURCE_EXHAUSTED","details":[{"quotaId":"GenerateRequestsPerMinutePerProjectPerModel-FreeTier"}]}}'), "rate");
  assert.equal(classifyGeminiFailure(403, "PERMISSION_DENIED"), "rejected");
  assert.equal(classifyGeminiFailure(400, "API_KEY_INVALID"), "rejected");
  assert.equal(classifyGeminiFailure(500, "internal"), "other");
  assert.equal(exhaustedUntilFor("daily", now)!.toISOString(), "2026-12-25T08:00:00.000Z");
  assert.equal(exhaustedUntilFor("rate", now)!.getTime(), now.getTime() + 60_000);
  assert.equal(exhaustedUntilFor("other", now), null);
});

test("mask never shows the full key", () => {
  assert.equal(maskGeminiKey("AQ.AxxxxxxxxxxxxxxxxxxxxxxxxRBtA"), "AQ.A...RBtA");
  assert.equal(maskGeminiKey("short"), "••••");
});

test("image-model daily quota is model scoped and does not mean the key is dead for chat", () => {
  const body = JSON.stringify({
    error: {
      code: 429,
      status: "RESOURCE_EXHAUSTED",
      details: [{ violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier", quotaDimensions: { model: "gemini-2.5-flash-preview-image" } }] }],
    },
  });
  assert.equal(classifyGeminiFailure(429, body), "daily");
  assert.equal(isModelScopedQuota(429, body), true);
  assert.equal(isQuotaPause("HTTP 429 daily gemini-2.5-flash-image: quota"), true);
  assert.equal(isQuotaPause("HTTP 403 rejected: free tier is not available"), false);
});
