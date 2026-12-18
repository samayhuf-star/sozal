import assert from "node:assert/strict";
import { test } from "node:test";

import { redactUpstream } from "./error-text";
import { bdtBoundaries, countPostsByWindow, readRateLimit, summarizeAccounts } from "./usage-core";

test("BDT boundaries roll at 18:00 UTC and month start is 1st 00:00 BDT", () => {
  // 2026-12-18T20:00Z is already 19 Dec 02:00 in Dhaka.
  const b = bdtBoundaries(new Date("2026-12-18T20:00:00Z"));
  assert.equal(b.todayStart.toISOString(), "2026-12-18T18:00:00.000Z");
  assert.equal(b.monthStart.toISOString(), "2026-11-30T18:00:00.000Z");
  assert.equal(b.last7dStart.toISOString(), "2026-12-11T20:00:00.000Z");
});

test("post windows count by created_at", () => {
  const now = new Date("2026-12-18T09:00:00Z");
  const b = bdtBoundaries(now);
  const rows = [
    { created_at: "2026-12-18T01:00:00Z" }, // today
    { created_at: "2026-12-17T20:00:00Z" }, // yesterday BDT? 02:00 on 18th BDT -> today
    { created_at: "2026-12-17T10:00:00Z" }, // 7d + month
    { created_at: "2026-12-05T10:00:00Z" }, // month only
    { created_at: "2026-11-20T10:00:00Z" }, // none
    { created_at: "garbage" },
    null,
  ];
  assert.deepEqual(countPostsByWindow(rows, b, now), { today: 2, last7d: 3, month: 4 });
});

test("accounts split connected vs disconnected and group by platform", () => {
  const s = summarizeAccounts(
    [
      { platform: "instagram", status: "connected" },
      { platform: "instagram", status: "disconnected" },
      { platform: "x", status: "connected" },
      { status: "connected" },
    ],
    10,
  );
  assert.equal(s.connected, 3);
  assert.equal(s.disconnected, 1);
  assert.equal(s.total, 10);
  assert.deepEqual(s.byPlatform, { instagram: 2, x: 1, unknown: 1 });
});

test("account summary never carries tokens or other fields", () => {
  const s = summarizeAccounts([
    { platform: "x", status: "connected", access_token: "SECRET-A", refresh_token: "SECRET-R", username: "bob" },
  ]);
  const json = JSON.stringify(s);
  assert.ok(!json.includes("SECRET"));
  assert.ok(!json.includes("bob"));
});

test("error redaction strips tokens", () => {
  const out = redactUpstream('{"access_token":"abc123","refresh_token":"def456"} Bearer xyz789');
  assert.ok(!/abc123|def456|xyz789/.test(out));
});

test("rate limit headers are read when present", () => {
  const h = new Headers({ "x-ratelimit-limit": "5", "x-ratelimit-remaining": "4", "x-ratelimit-reset": "1" });
  assert.deepEqual(readRateLimit(h), { limit: 5, remaining: 4, reset: "1" });
  assert.equal(readRateLimit(new Headers()), null);
});
