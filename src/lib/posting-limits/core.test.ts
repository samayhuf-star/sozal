import assert from "node:assert/strict";
import test from "node:test";

import { decide, mentionsBlockedTerm, parseRules, type PostFacts } from "@/lib/posting-limits/core";
import rulesFile from "@/lib/posting-limits/rules.json";

const rules = parseRules(rulesFile)!;
// 2026-03-10 12:00 IST = 06:30 UTC
const noon = new Date("2026-03-10T06:30:00Z");
const hoursBefore = (h: number, from = noon) => new Date(from.getTime() - h * 3_600_000);

function post(extra: Partial<PostFacts> = {}): PostFacts {
  return { approvedAt: new Date("2026-03-09T00:00:00Z"), caption: "Hello", brandName: "Klenzer", brandSlug: "klenzer", accounts: [{ id: "spc_1", displayName: "Klenzer IG", username: "klenzer" }], ...extra };
}
const run = (over: Partial<Parameters<typeof decide>[0]> = {}) =>
  decide({ rules, post: post(), history: new Map([["spc_1", []]]), sendTimes: [noon], ...over });

test("the shipped rules file parses", () => {
  assert.equal(rules.maxPostsPerAccountPerDay, 1);
  assert.equal(rules.minGapMs, 4 * 3_600_000);
  assert.equal(rules.startMinute, 540);
  assert.equal(rules.endMinute, 1260);
});

test("an approved post inside hours with no history may go", () => {
  assert.deepEqual(run(), { ok: true });
});

test("unreadable or incomplete rules refuse everything", () => {
  assert.equal(parseRules(null), null);
  assert.equal(parseRules({}), null);
  assert.equal(parseRules({ ...rulesFile, requireApproval: false }), null);
  assert.equal(parseRules({ ...rulesFile, blockedBrandTerms: [] }), null);
  assert.equal(parseRules({ ...rulesFile, sendWindow: { startHour: 21, endHour: 9, utcOffsetMinutes: 330 } }), null);
  assert.equal(parseRules({ ...rulesFile, maxPostsPerAccountPerDay: "1" }), null);
  const d = run({ rules: null });
  assert.equal(d.ok === false && d.code, "RULES_UNREADABLE");
});

test("unreadable history refuses", () => {
  const d = run({ history: null });
  assert.equal(d.ok === false && d.code, "HISTORY_UNREADABLE");
});

test("a post nobody approved is refused", () => {
  const d = run({ post: post({ approvedAt: null }) });
  assert.equal(d.ok === false && d.code, "NOT_APPROVED");
});

test("send window: 09:00 IST allowed, 08:59 and 21:00 refused", () => {
  const at = (iso: string) => run({ sendTimes: [new Date(iso)] });
  assert.equal(at("2026-03-10T03:30:00Z").ok, true); // 09:00
  assert.equal(at("2026-03-10T15:29:00Z").ok, true); // 20:59
  assert.equal(at("2026-03-10T03:29:00Z").ok, false); // 08:59
  assert.equal(at("2026-03-10T15:30:00Z").ok, false); // 21:00
  assert.equal(at("2026-03-10T20:00:00Z").ok, false); // 01:30 next day
});

test("a scheduled time outside hours is refused even when now is inside", () => {
  const d = run({ sendTimes: [noon, new Date("2026-03-10T18:00:00Z")] });
  assert.equal(d.ok === false && d.code, "OUTSIDE_HOURS");
});

test("an invalid send time refuses", () => {
  assert.equal(run({ sendTimes: [new Date("nope")] }).ok, false);
  assert.equal(run({ sendTimes: [] }).ok, false);
});

test("one post a day per account (IST day)", () => {
  // earlier today IST 09:30
  const d = run({ history: new Map([["spc_1", [new Date("2026-03-10T04:00:00Z")]]]) });
  assert.equal(d.ok === false && d.code, "DAILY_LIMIT");
  // yesterday evening is a different IST day and more than 4h away
  assert.equal(run({ history: new Map([["spc_1", [hoursBefore(18)]]]) }).ok, true);
});

test("IST midnight, not UTC midnight, starts a new day", () => {
  // 20:00 IST on the 9th is 14:30 UTC on the 9th; send 10th 09:30 IST
  const sent = new Date("2026-03-09T14:30:00Z");
  assert.equal(run({ history: new Map([["spc_1", [sent]]]), sendTimes: [new Date("2026-03-10T04:00:00Z")] }).ok, true);
});

test("at least 4 hours apart, also against a later scheduled post", () => {
  const near = run({ history: new Map([["spc_1", [hoursBefore(3.9)]]]) });
  assert.equal(near.ok === false && near.code, "DAILY_LIMIT");
  // different day so gap rule is the one that fires: send at 09:30 IST, last at 22:00 IST previous day = 11.5h → ok; use 00:00-ish check separately
  const gap = decide({
    rules: { ...rules, maxPostsPerAccountPerDay: 5 },
    post: post(),
    history: new Map([["spc_1", [hoursBefore(3.9)]]]),
    sendTimes: [noon],
  });
  assert.equal(gap.ok === false && gap.code, "TOO_SOON");
  const ok = decide({ rules: { ...rules, maxPostsPerAccountPerDay: 5 }, post: post(), history: new Map([["spc_1", [hoursBefore(4)]]]), sendTimes: [noon] });
  assert.equal(ok.ok, true);
  const future = decide({ rules: { ...rules, maxPostsPerAccountPerDay: 5 }, post: post(), history: new Map([["spc_1", [new Date(noon.getTime() + 3_600_000)]]]), sendTimes: [noon] });
  assert.equal(future.ok === false && future.code, "TOO_SOON");
});

test("another account's history does not block this one", () => {
  assert.equal(run({ history: new Map([["spc_1", []], ["spc_2", [hoursBefore(1)]]]) }).ok, true);
});

test("every account in the send is checked", () => {
  const two = post({ accounts: [{ id: "spc_1", displayName: "A", username: "a" }, { id: "spc_2", displayName: "B", username: "b" }] });
  const d = run({ post: two, history: new Map([["spc_1", []], ["spc_2", [hoursBefore(1)]]]) });
  assert.equal(d.ok, false);
});

test("CryptoGold: by brand, by account, by any text, any spelling", () => {
  const code = (p: PostFacts) => { const d = run({ post: p }); return d.ok ? "ok" : d.code; };
  assert.equal(code(post({ brandName: "CryptoGold" })), "BLOCKED_BRAND");
  assert.equal(code(post({ brandSlug: "crypto-gold" })), "BLOCKED_BRAND");
  assert.equal(code(post({ accounts: [{ id: "spc_1", displayName: "x", username: "crypto_gold_official" }] })), "BLOCKED_BRAND");
  assert.equal(code(post({ accounts: [{ id: "spc_1", displayName: "Crypto Gold", username: "x" }] })), "BLOCKED_BRAND");
  assert.equal(code(post({ caption: "Join CRYPTOGOLD today" })), "BLOCKED_BRAND");
  assert.equal(code(post({ title: "crypto gold news" })), "BLOCKED_BRAND");
  assert.equal(code(post({ accounts: [{ id: "spc_1", displayName: "x", username: "x", captionOverride: "Crypto-Gold!" }] })), "BLOCKED_BRAND");
  assert.equal(code(post({ extraText: ["see cryptogold.com"] })), "BLOCKED_BRAND");
  assert.equal(code(post({ caption: "Crypto is fun, gold is shiny" })), "ok");
});

test("CryptoGold is refused before the other rules, even when approved and in hours", () => {
  const d = run({ post: post({ brandName: "CryptoGold" }), history: null });
  assert.equal(d.ok === false && d.code, "BLOCKED_BRAND");
});

test("no post, or no matched account, refuses", () => {
  assert.equal(run({ post: null }).ok, false);
  assert.equal(run({ post: post({ accounts: [] }) }).ok, false);
});

test("mentionsBlockedTerm handles empty text", () => {
  assert.equal(mentionsBlockedTerm(null, ["CryptoGold"]), false);
  assert.equal(mentionsBlockedTerm("", ["CryptoGold"]), false);
});
