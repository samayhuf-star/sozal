import assert from "node:assert/strict";
import { test } from "node:test";

import { publisherHarness } from "./testing/publisher";

const h = publisherHarness();
h.brand("A");
h.brand("B");
h.account("a_x", "A", { platform: "X" });
h.account("b_fb", "B", { platform: "FACEBOOK" });

test("a post is never sent to a page that belongs to another brand", async () => {
  const { publishPost } = await import("./publishing");
  h.duePost("cross", "A", ["b_fb"]);
  await publishPost("cross");
  assert.equal(h.sent.length, 0);
  assert.equal(h.target("cross", "b_fb").status, "FAILED");
  assert.match(String(h.target("cross", "b_fb").failureReason), /another brand/);
  assert.equal(h.db.get("post", "cross").status, "FAILED");
});

test("the post's own accounts still go out when one target belongs to another brand", async () => {
  const { publishPost } = await import("./publishing");
  h.duePost("mixed", "A", ["a_x", "b_fb"]);
  await publishPost("mixed");
  assert.deepEqual(h.sent.map((item) => item.accountIds), [["spc_a_x"]]);
  assert.equal(h.target("mixed", "a_x").status, "PUBLISHING");
  assert.equal(h.target("mixed", "b_fb").status, "FAILED");
});

test("a reminder is not emailed for another brand's Quora account", async () => {
  const { publishPost } = await import("./publishing");
  h.db.add("user", { id: "u", email: "author@example.test" });
  h.account("b_quora", "B", { platform: "QUORA", postformeAccountId: null });
  h.duePost("quora", "A", ["b_quora"], { authorId: "u" });
  await publishPost("quora");
  assert.equal(h.emails.length, 0);
  assert.equal(h.target("quora", "b_quora").status, "FAILED");
});

test("a normal post in its own brand publishes as before", async () => {
  const { publishPost } = await import("./publishing");
  h.sent.length = 0;
  h.duePost("own", "A", ["a_x"]);
  await publishPost("own");
  assert.equal(h.sent.length, 1);
  assert.equal(h.db.get("post", "own").status, "PUBLISHING");
});
