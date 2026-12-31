import assert from "node:assert/strict";
import test from "node:test";

import { publisherHarness } from "./testing/publisher";

const t = publisherHarness();
const MINUTE = 60_000;
const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE);

/** The server stopped while sending p1. `handedOver`: Post for Me had already created the post. */
function crash({ handedOver, minutes = 20 }: { handedOver: boolean; minutes?: number }) {
  t.db.tables = {};
  t.sent.length = 0;
  t.remote.length = 0;
  t.brand("w1");
  t.account("fb", "w1");
  t.duePost("p1", "w1", ["fb"], { status: "PUBLISHING", scheduledAt: ago(minutes), updatedAt: ago(minutes), sendAttemptedAt: handedOver ? ago(minutes) : null });
  if (handedOver) {
    t.remote.push({ id: "sp_lost", postId: "p1", status: "processed", createdAt: ago(minutes), accountIds: ["spc_fb"], results: [{ accountId: "spc_fb", status: "success", platformUrl: "https://network.test/1" }] });
  }
}

const post = () => t.db.get("post", "p1");
async function jobs() {
  const { reconcileStuckTargets, sweepDuePosts } = await import("./publishing");
  await reconcileStuckTargets();
  await sweepDuePosts();
}

test("a post cut off before it reached Post for Me is sent, once", async () => {
  crash({ handedOver: false });
  await jobs();
  await jobs();
  assert.equal(t.sent.length, 1);
  assert.equal(post().postformePostId, t.remote[0].id);
});

test("a post cut off after it reached Post for Me is marked published, not sent again", async () => {
  crash({ handedOver: true });
  await jobs();
  assert.equal(t.sent.length, 0);
  assert.equal(post().status, "PUBLISHED");
  assert.equal(t.target("p1", "fb").platformUrl, "https://network.test/1");
});

const HELD = /could not confirm whether this was already posted.*Check the network first/;

test("after a restart a post is held when its earlier try does not show up, or shows no result for the account", async () => {
  for (const minutes of [20, 25 * 60]) {
    for (const visible of [false, true]) {
      crash({ handedOver: true, minutes });
      if (visible) t.remote[0].results = [];
      else t.remote.length = 0;
      await jobs();
      await jobs();
      assert.equal(t.sent.length, 0, `${minutes} minutes, visible ${visible}`);
      assert.equal(post().status, "FAILED");
      assert.match(String(t.target("p1", "fb").failureReason), HELD);
    }
  }
});

test("after a restart an account that clearly failed is sent again while the silent one is held", async () => {
  crash({ handedOver: true });
  t.account("x", "w1", { platform: "X" });
  t.db.add("postTarget", { id: "p1:x", postId: "p1", socialAccountId: "x", status: "PUBLISHING" });
  Object.assign(t.remote[0], { accountIds: ["spc_fb", "spc_x"], results: [{ accountId: "spc_x", status: "failed", error: "Video too long" }] });
  await jobs();
  assert.deepEqual(t.sent.map((item) => item.accountIds), [["spc_x"]]);
  assert.match(String(t.target("p1", "fb").failureReason), HELD);
});

test("a send that is still running is left alone", async () => {
  crash({ handedOver: false, minutes: 5 });
  await jobs();
  assert.equal(t.sent.length, 0);
  assert.equal(post().status, "PUBLISHING");
});

test("a post more than a day late is not sent by itself, but one that did go out is still recognised", async () => {
  crash({ handedOver: false, minutes: 25 * 60 });
  await jobs();
  assert.equal(t.sent.length, 0);
  assert.equal(post().status, "FAILED");
  assert.match(String(post().failureReason), /more than a day late/);

  crash({ handedOver: true, minutes: 25 * 60 });
  await jobs();
  assert.equal(post().status, "PUBLISHED");
});

test("a late post never counts as published while a reminder was not sent", async () => {
  for (const apiAccountDone of [false, true]) {
    crash({ handedOver: false, minutes: 25 * 60 });
    t.account("quora", "w1", { platform: "QUORA", postformeAccountId: null });
    t.db.add("postTarget", { id: "p1:quora", postId: "p1", socialAccountId: "quora", status: "SCHEDULED" });
    if (apiAccountDone) t.target("p1", "fb").status = "PUBLISHED";
    else t.db.tables.postTarget = t.db.rows("postTarget").filter((target) => target.socialAccountId === "quora");
    await jobs();
    assert.equal(t.target("p1", "quora").status, "FAILED");
    assert.equal(post().status, apiAccountDone ? "PARTIAL" : "FAILED");
  }
});
