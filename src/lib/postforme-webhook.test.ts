import assert from "node:assert/strict";
import test from "node:test";

import { MOVED_TO_ANOTHER_BRAND } from "./account-health";
import { stubModules } from "./testing/harness";
import { publisherHarness } from "./testing/publisher";

const t = publisherHarness();
stubModules({
  "@/lib/env": { env: (key: string) => (key === "POSTFORME_WEBHOOK_SECRET" ? "hook" : undefined), appUrl: () => "http://test.local" },
});

/** Payloads as documented in Post for Me's OpenAPI file (SocialPostResultDto, SocialPostDto, SocialAccountDto). */
const result = (account: string, success: boolean, extra: Record<string, unknown> = {}) => ({
  event_type: "social.post.result.created",
  data: { id: `spr_${account}`, post_id: "sp_1", social_account_id: `spc_${account}`, success, error: null, details: {}, platform_data: {}, media: null, ...extra },
});
const account = (id: string, status: string) => ({ event_type: "social.account.updated", data: { id: `spc_${id}`, platform: "facebook", username: id, user_id: "1", status } });

async function deliver(body: unknown) {
  const { POST } = await import("../app/api/postforme/webhook/route");
  return POST(new Request("http://test.local/api/postforme/webhook", { method: "POST", headers: { "post-for-me-webhook-secret": "hook" }, body: JSON.stringify(body) }), {});
}

function reset() {
  t.db.tables = {};
  t.brand("w1");
  t.brand("w2");
  t.account("fb", "w1");
  t.account("x", "w1", { platform: "X" });
  t.duePost("p1", "w1", ["fb", "x"], { status: "PUBLISHING", postformePostId: "sp_1" });
  for (const id of ["fb", "x"]) t.target("p1", id).status = "PUBLISHING";
}

const post = () => t.db.get("post", "p1");

test("documented results settle each account, with its link or its error", async () => {
  reset();
  await deliver(result("fb", true, { platform_data: { id: "9", url: "https://facebook.test/9" } }));
  assert.deepEqual([t.target("p1", "fb").status, t.target("p1", "fb").platformUrl, post().status], ["PUBLISHED", "https://facebook.test/9", "PUBLISHING"]);
  await deliver(result("x", false, { error: { message: "Duplicate content" } }));
  assert.deepEqual([t.target("p1", "x").status, t.target("p1", "x").failureReason, post().status], ["FAILED", "Duplicate content", "PARTIAL"]);
});

test("a published account is never taken back", async () => {
  reset();
  await deliver(result("fb", true));
  await deliver(result("x", true));
  assert.equal(post().status, "PUBLISHED");
  await deliver(result("fb", false, { id: "spr_late", error: "Too late" }));
  await deliver({ event_type: "social.post.updated", data: { id: "sp_1", external_id: "p1", status: "processed" } });
  assert.deepEqual([post().status, t.target("p1", "fb").status, t.target("p1", "x").status], ["PUBLISHED", "PUBLISHED", "PUBLISHED"]);
});

test("a disconnected account is flagged, and connecting it clears that", async () => {
  reset();
  t.account("moved", "w2", { postformeAccountId: "spc_fb", health: "DISCONNECTED", disconnectedAt: new Date(), healthDetail: MOVED_TO_ANOTHER_BRAND });
  const fb = t.db.get("socialAccount", "fb");
  await deliver(account("fb", "disconnected"));
  assert.equal(fb.health, "DISCONNECTED");
  assert.ok(fb.disconnectedAt);
  assert.equal(t.db.get("socialAccount", "x").health, "HEALTHY");
  await deliver(account("fb", "connected"));
  assert.deepEqual([fb.health, fb.disconnectedAt], ["HEALTHY", null]);
  // The copy another brand kept shares the id and stays disconnected.
  assert.equal(t.db.get("socialAccount", "moved").health, "DISCONNECTED");
});

test("an event that could not be handled is delivered again, a handled one is not repeated", async () => {
  reset();
  const event = result("fb", true);
  const rows = t.db.rows;
  // The database goes away halfway: after the duplicate check, before the result is stored.
  t.db.rows = function (model: string) {
    if (model === "post") throw new Error("database is away");
    return rows.call(this, model);
  };
  assert.equal((await deliver(event)).status, 500);
  t.db.rows = rows;
  assert.equal((await deliver(event)).status, 200);
  assert.equal(t.target("p1", "fb").status, "PUBLISHED");
  assert.equal(((await (await deliver(event)).json()) as { duplicate?: boolean }).duplicate, true);
});
