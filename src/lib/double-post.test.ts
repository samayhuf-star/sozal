import assert from "node:assert/strict";
import test from "node:test";

import { publisherHarness } from "./testing/publisher";

const t = publisherHarness();
const MINUTE = 60_000;
const real = { createPost: t.adapter.createPost!, findPosts: t.adapter.findPosts!, getPostResults: t.adapter.getPostResults! };

function reset() {
  t.db.tables = {};
  t.sent.length = 0;
  t.remote.length = 0;
  Object.assign(t.adapter, real);
  t.brand("w1");
  t.account("fb", "w1");
  t.account("x", "w1", { platform: "X" });
}

const post = (id = "p1") => t.db.get("post", id);
const statuses = () => [t.target("p1", "fb").status, t.target("p1", "x").status];
const age = (minutes: number) => {
  const when = new Date(Date.now() - minutes * MINUTE);
  Object.assign(post(), { sendAttemptedAt: when, scheduledAt: when, updatedAt: when });
  for (const item of t.remote) item.createdAt = when;
};
const ok = (id: string) => ({ accountId: `spc_${id}`, status: "success" as const, platformUrl: `https://network.test/${id}` });
const no = (id: string) => ({ accountId: `spc_${id}`, status: "failed" as const, error: "Video too long" });

/** Post for Me creates the post, but Sozal never hears back. */
const loseAnswer = () => Object.assign(t.adapter, {
  createPost: async (input: Parameters<typeof real.createPost>[0]) => {
    await real.createPost(input);
    throw new Error("Post for Me did not respond within 45s (/v1/social-posts).");
  },
});
const publish = async () => (await import("./publishing")).publishPost("p1");
const retry = async () => (await import("./post-retry")).retryFailedPostById("p1");
const sync = async () => (await import("./publishing")).syncPublishingPosts();

test("a timeout followed by Retry creates one remote post", async () => {
  reset();
  t.duePost("p1", "w1", ["fb", "x"]);
  loseAnswer();
  // The post is not visible yet when Sozal looks right after the timeout.
  t.adapter.findPosts = async () => [];
  await publish();
  assert.equal(post().status, "FAILED");
  assert.match(String(post().failureReason), /could not confirm whether this was already posted.*Check the network first/);

  Object.assign(t.adapter, real);
  await retry();
  assert.equal(t.sent.length, 1);
  assert.equal(post().status, "PUBLISHING");
  assert.equal(post().postformePostId, "sp_" + t.remote[0].id.slice(3));

  t.remote[0].results = [ok("fb"), ok("x")];
  post().updatedAt = new Date(Date.now() - MINUTE);
  await sync();
  assert.equal(post().status, "PUBLISHED");
});

test("a timeout is settled at once when Post for Me already shows the post", async () => {
  reset();
  t.duePost("p1", "w1", ["fb", "x"]);
  loseAnswer();
  await publish();
  assert.deepEqual([post().status, ...statuses()], ["PUBLISHING", "PUBLISHING", "PUBLISHING"]);
});

test("a try that does not show up at Post for Me holds the post, however long ago it was", async () => {
  reset();
  t.duePost("p1", "w1", ["fb"]);
  t.adapter.createPost = async () => { throw new Error("fetch failed"); };
  await publish();
  Object.assign(t.adapter, real);
  await retry();
  assert.equal(t.sent.length, 0);
  assert.equal(post().status, "FAILED");

  for (const minutes of [5, 60, 25 * 60, 90 * 24 * 60]) {
    post().sendAttemptedAt = new Date(Date.now() - minutes * MINUTE);
    await retry();
    assert.equal(t.sent.length, 0, `${minutes} minutes later`);
    assert.equal(post().status, "FAILED");
    assert.match(String(t.target("p1", "fb").failureReason), /could not confirm whether this was already posted.*Check the network first/);
  }
});

test("an older try that failed does not clear a newer one that does not show up", async () => {
  reset();
  t.duePost("p1", "w1", ["fb"]);
  await publish();
  Object.assign(t.remote[0], { status: "processed", createdAt: new Date(Date.now() - 120 * MINUTE), results: [no("fb")] });
  Object.assign(post(), { status: "FAILED", sendAttemptedAt: new Date(Date.now() - 60 * MINUTE) });
  t.target("p1", "fb").status = "FAILED";
  await retry();
  assert.equal(t.sent.length, 1);
  assert.match(String(post().failureReason), /could not confirm/);
});

test("a quick Retry whose answer is lost is not mistaken for the try before it", async () => {
  reset();
  t.duePost("p1", "w1", ["fb"]);
  await publish();
  Object.assign(t.remote[0], { status: "processed", createdAt: new Date(Date.now() - 30_000), results: [no("fb")] });
  Object.assign(post(), { status: "FAILED", sendAttemptedAt: new Date(Date.now() - 30_000) });
  t.target("p1", "fb").status = "FAILED";
  let tries = 0;
  t.adapter.createPost = async () => { tries += 1; throw new Error("fetch failed"); };
  await retry();
  assert.equal(tries, 1);
  for (let i = 0; i < 2; i++) {
    assert.match(String(post().failureReason), /could not confirm/);
    await retry();
  }
  assert.equal(tries, 1);
});

test("Retry holds an account the finished post says nothing about, and still sends to one that clearly failed", async () => {
  reset();
  t.duePost("p1", "w1", ["fb", "x"]);
  await publish();
  Object.assign(t.remote[0], { status: "processed", results: [no("x")] });
  post().status = "FAILED";
  for (const id of ["fb", "x"]) t.target("p1", id).status = "FAILED";
  await retry();
  assert.deepEqual(t.sent.map((item) => item.accountIds), [["spc_fb", "spc_x"], ["spc_x"]]);
  assert.match(String(t.target("p1", "fb").failureReason), /could not confirm/);

  // The second try says nothing about it either, and must not make it look safe.
  Object.assign(t.remote[1], { status: "processed", results: [ok("x")] });
  Object.assign(post(), { status: "PARTIAL" });
  t.target("p1", "x").status = "PUBLISHED";
  await retry();
  assert.equal(t.sent.length, 2);
  assert.equal(t.target("p1", "fb").status, "FAILED");
});

test("a finished post that does not list its accounts holds every account without a result", async () => {
  reset();
  t.duePost("p1", "w1", ["fb", "x"]);
  await publish();
  Object.assign(t.remote[0], { status: "processed", accountIds: [], results: [no("x")] });
  post().status = "FAILED";
  for (const id of ["fb", "x"]) t.target("p1", id).status = "FAILED";
  await retry();
  assert.deepEqual(t.sent.slice(1).map((item) => item.accountIds), [["spc_x"]]);
});

test("Retry sends only to the accounts that did not get the post, whatever Sozal had written down", async () => {
  reset();
  t.duePost("p1", "w1", ["fb", "x"]);
  await publish();
  Object.assign(t.remote[0], { status: "processed", results: [ok("fb"), no("x")] });
  for (const id of ["fb", "x"]) Object.assign(t.target("p1", id), { status: "FAILED", failureReason: "No confirmation came back" });
  post().status = "FAILED";
  await retry();
  assert.deepEqual(t.sent.map((item) => item.accountIds), [["spc_fb", "spc_x"], ["spc_x"]]);
  assert.equal(t.target("p1", "fb").status, "PUBLISHED");
  assert.equal(t.target("p1", "fb").platformUrl, "https://network.test/fb");
});

test("an account connected again under a new id is still recognised as having the post", async () => {
  reset();
  t.duePost("p1", "w1", ["fb"]);
  await publish();
  Object.assign(t.remote[0], { status: "processed", results: [ok("fb")] });
  Object.assign(post(), { status: "FAILED" });
  t.target("p1", "fb").status = "FAILED";
  Object.assign(t.db.get("socialAccount", "fb"), { health: "DISCONNECTED", disconnectedAt: new Date() });
  t.account("fb2", "w1", { username: "fb", displayName: "fb" });
  await retry();
  assert.equal(t.sent.length, 1);
  assert.equal(post().status, "PUBLISHED");
});

test("an account that got the post and cannot be recognised any more holds the targets it could be", async () => {
  for (const rowGone of [false, true]) {
    reset();
    t.duePost("p1", "w1", ["fb"]);
    await publish();
    Object.assign(t.remote[0], { status: "processed", results: [ok("fb")] });
    // Connected again under another name, and the post was moved to the new account by hand.
    t.account("fb2", "w1", { username: "renamed", displayName: "renamed" });
    Object.assign(t.db.get("socialAccount", "fb"), { health: "DISCONNECTED", disconnectedAt: new Date() });
    Object.assign(t.target("p1", "fb"), { status: "FAILED", socialAccountId: "fb2" });
    if (rowGone) t.db.tables.socialAccount = t.db.rows("socialAccount").filter((account) => account.id !== "fb");
    post().status = "FAILED";
    await retry();
    assert.equal(t.sent.length, 1);
    assert.match(String(post().failureReason), /could not confirm/);
  }
});

test("an account taken off the post does not hold the others", async () => {
  reset();
  t.duePost("p1", "w1", ["fb", "x"]);
  await publish();
  Object.assign(t.remote[0], { status: "processed", results: [ok("fb"), no("x")] });
  t.db.tables.postTarget = t.db.rows("postTarget").filter((target) => target.socialAccountId === "x");
  t.target("p1", "x").status = "FAILED";
  post().status = "FAILED";
  await retry();
  assert.deepEqual(t.sent.slice(1).map((item) => item.accountIds), [["spc_x"]]);
});

test("when the lookup fails nothing is sent", async () => {
  reset();
  t.duePost("p1", "w1", ["fb"], { status: "FAILED", sendAttemptedAt: new Date(Date.now() - 60 * MINUTE) });
  t.target("p1", "fb").status = "FAILED";
  t.adapter.findPosts = async () => { throw new Error("Post for Me 500"); };
  await retry();
  assert.equal(t.sent.length, 0);
  assert.match(String(post().failureReason), /could not check/);
});

test("a post Post for Me turned down can be retried at once", async () => {
  reset();
  t.duePost("p1", "w1", ["fb"]);
  t.adapter.createPost = async () => { throw Object.assign(new Error("Post for Me 400: bad media"), { status: 400 }); };
  await publish();
  assert.equal(post().failureReason, "Post for Me 400: bad media");
  Object.assign(t.adapter, real);
  await retry();
  assert.equal(t.sent.length, 1);
});

test("a slow post is not called failed while Post for Me is still working on it", async () => {
  reset();
  t.duePost("p1", "w1", ["fb", "x"]);
  await publish();
  age(45);
  await sync();
  assert.deepEqual([post().status, ...statuses()], ["PUBLISHING", "PUBLISHING", "PUBLISHING"]);

  // Finished, but one account never got a result.
  age(45);
  Object.assign(t.remote[0], { status: "processed", results: [ok("fb")] });
  await sync();
  assert.deepEqual([post().status, ...statuses()], ["PARTIAL", "PUBLISHED", "FAILED"]);

  reset();
  t.duePost("p1", "w1", ["fb", "x"]);
  await publish();
  age(25 * 60);
  await sync();
  assert.equal(post().status, "FAILED");
});

test("only a list of this post's own rows counts as an answer from Post for Me", async () => {
  const { remotePosts } = await import("./postforme/live");
  const row = { id: "sp1", external_id: "p1", status: "Processed", created_at: "2026-12-30T10:00:00Z", social_accounts: [{ id: "spc_1" }, "spc_2"] };
  assert.deepEqual(remotePosts({ data: [row] }, "p1"), [{ id: "sp1", status: "processed", createdAt: new Date("2026-12-30T10:00:00Z"), accountIds: ["spc_1", "spc_2"] }]);
  assert.deepEqual(remotePosts({ data: [] }, "p1"), []);
  assert.throws(() => remotePosts({ data: [{ ...row, external_id: "other" }] }, "p1"));
  assert.throws(() => remotePosts(undefined, "p1"));
});

test("a post that finishes while Sozal is asking is not called failed", async () => {
  reset();
  t.duePost("p1", "w1", ["fb", "x"]);
  await publish();
  age(45);
  t.adapter.findPosts = async (postId) => {
    Object.assign(t.remote[0], { status: "processed", results: [ok("fb"), ok("x")] });
    return real.findPosts(postId);
  };
  await sync();
  assert.deepEqual([post().status, ...statuses()], ["PUBLISHED", "PUBLISHED", "PUBLISHED"]);
});
