import assert from "node:assert/strict";
import test from "node:test";

import { publisherHarness } from "./testing/publisher";

const t = publisherHarness();

test("a post with one live and one disconnected account ends partly published, with the reason", async () => {
  t.brand("w1");
  t.account("fb", "w1");
  t.account("x", "w1", { platform: "X", health: "DISCONNECTED", disconnectedAt: new Date() });
  t.duePost("p1", "w1", ["fb", "x"]);
  const { publishPost, syncPublishingPosts } = await import("./publishing");
  await publishPost("p1");
  assert.deepEqual(t.sent.map((item) => item.accountIds), [["spc_fb"]]);
  assert.equal(t.target("p1", "x").status, "FAILED");
  assert.match(String(t.target("p1", "x").failureReason), /not connected/);

  Object.assign(t.remote[0], { status: "processed", results: [{ accountId: "spc_fb", status: "success", platformUrl: "https://network.test/1" }] });
  t.db.get("post", "p1").updatedAt = new Date(Date.now() - 60_000);
  await syncPublishingPosts();
  assert.deepEqual([t.db.get("post", "p1").status, t.target("p1", "fb").status, t.target("p1", "x").status], ["PARTIAL", "PUBLISHED", "FAILED"]);
});
