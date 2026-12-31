import assert from "node:assert/strict";
import test from "node:test";

import { publisherHarness } from "./testing/publisher";

const t = publisherHarness();
const DEAD = "Failed to post to Twitter: Request failed with code 401 - Unauthorized";
const LOCKED = "Failed to post to Twitter: Request failed with code 403 - Forbidden: Your account is temporarily locked.";
const HOUR = 60 * 60_000;

function reset() {
  t.db.tables = {};
  t.sent.length = 0;
  t.emails.length = 0;
  t.remote.length = 0;
  t.brand("w1");
  for (const [id, role] of [["owner", "OWNER"], ["editor", "EDITOR"]]) {
    t.db.add("user", { id, email: `${id}@example.test` });
    t.db.add("workspaceMember", { workspaceId: "w1", userId: id, role });
  }
  t.account("x", "w1", { platform: "X" });
  t.account("fb", "w1");
}

const sentTo = () => t.sent.map((post) => [post.postId, post.accountIds.map((id) => id.replace("spc_", "")).join("+")].join(">"));
const account = (id = "x") => t.db.get("socialAccount", id);

/** Send the post and let the network answer for each account: an error text, or null when it went through. */
async function sendAndAnswer(postId: string, answers: Record<string, string | null>) {
  const { publishPost, applyResults } = await import("./publishing");
  await publishPost(postId);
  const remoteId = String(t.db.get("post", postId).postformePostId);
  const results = Object.entries(answers).map(([id, error]) => ({ accountId: `spc_${id}`, status: error ? ("failed" as const) : ("success" as const), error }));
  await applyResults(postId, remoteId, results);
}

test("after one 401 the next post is held, one email goes out, and reconnecting releases the post", async () => {
  reset();
  const { applyResults, publishPost, sweepDuePosts } = await import("./publishing");
  t.duePost("p1", "w1", ["x", "fb"]);
  await sendAndAnswer("p1", { x: DEAD, fb: null });
  t.duePost("p2", "w1", ["x", "fb"]);
  t.duePost("p3", "w1", ["x"]);
  await publishPost("p2");
  await publishPost("p3");

  assert.deepEqual(sentTo(), ["p1>x+fb", "p2>fb"]);
  assert.match(String(t.target("p2", "x").failureReason), /^Held: /);
  assert.deepEqual(t.emails.map((email) => email.to), ["owner@example.test"]);
  assert.match(t.emails[0].subject, /^X.* @x needs reconnecting$/);

  const { loginWorksAgain } = await import("./account-login");
  await loginWorksAgain({ postformeAccountId: { in: ["spc_x"] } });
  await sweepDuePosts();
  assert.deepEqual(sentTo(), ["p1>x+fb", "p2>fb", "p3>x"], "p2 still waits for Facebook's answer, p1 really failed and waits for Retry");

  await applyResults("p2", null, [{ accountId: "spc_fb", status: "success" }]);
  await sweepDuePosts();
  assert.deepEqual(sentTo().slice(3), ["p2>x"]);
});

test("a partly sent post goes out only to the account it was held for", async () => {
  reset();
  const { applyResults, publishPost, sweepDuePosts } = await import("./publishing");
  const { loginWorksAgain } = await import("./account-login");
  Object.assign(account(), { loginFailedAt: new Date(), loginFailedReason: DEAD });
  t.duePost("p1", "w1", ["x", "fb"]);
  await publishPost("p1");
  await applyResults("p1", "sp", [{ accountId: "spc_fb", status: "success" }]);
  assert.equal(t.db.get("post", "p1").status, "PARTIAL");
  await loginWorksAgain({ id: "x" });
  await sweepDuePosts();
  assert.deepEqual(sentTo(), ["p1>fb", "p1>x"]);
});

test("reconnecting does not release old posts, dismissed posts, or posts that failed for another reason", async () => {
  reset();
  const { publishPost } = await import("./publishing");
  const { loginWorksAgain } = await import("./account-login");
  Object.assign(account(), { loginFailedAt: new Date(), loginFailedReason: DEAD });
  t.duePost("old", "w1", ["x"], { scheduledAt: new Date(Date.now() - 30 * HOUR) });
  t.duePost("gone", "w1", ["x"]);
  t.duePost("broken", "w1", ["x", "fb"]);
  for (const id of ["old", "gone", "broken"]) await publishPost(id);
  t.db.get("post", "gone").dismissedAt = new Date();
  Object.assign(t.target("broken", "fb"), { status: "FAILED", failureReason: "Video too long" });
  t.db.get("post", "broken").status = "FAILED";
  assert.equal(await loginWorksAgain({ id: "x" }), 0);
});

test("an account that comes back as a new row releases the posts held on the old one", async () => {
  reset();
  const { publishPost, sweepDuePosts } = await import("./publishing");
  const { loginWorksAgain } = await import("./account-login");
  Object.assign(account(), { loginFailedAt: new Date(), loginFailedReason: DEAD });
  t.duePost("p1", "w1", ["x"]);
  await publishPost("p1");
  Object.assign(account(), { health: "DISCONNECTED", disconnectedAt: new Date() });
  t.account("x2", "w1", { platform: "X", username: "x", displayName: "x" });
  await loginWorksAgain({ postformeAccountId: { in: ["spc_x2"] } });
  await sweepDuePosts();
  assert.deepEqual(sentTo(), ["p1>x2"]);
});

test("the hold ends by itself after a day, a second refusal restarts it without a second email", async () => {
  reset();
  t.duePost("p1", "w1", ["x"]);
  await sendAndAnswer("p1", { x: LOCKED });
  assert.match(t.emails[0].subject, /is locked by the network/);
  account().loginFailedAt = new Date(Date.now() - 25 * HOUR);
  t.duePost("p2", "w1", ["x"]);
  await sendAndAnswer("p2", { x: LOCKED });
  assert.deepEqual(sentTo(), ["p1>x", "p2>x"]);
  assert.ok(Date.now() - (account().loginFailedAt as Date).getTime() < HOUR);
  assert.equal(t.emails.length, 1);
});

test("pressing Retry tries a held account, and a success clears the problem", async () => {
  reset();
  const { applyResults, publishPost } = await import("./publishing");
  const { retryFailedPostById } = await import("./post-retry");
  Object.assign(account(), { loginFailedAt: new Date(), loginFailedReason: LOCKED });
  t.duePost("p1", "w1", ["x"]);
  await publishPost("p1");
  assert.deepEqual(sentTo(), []);
  await retryFailedPostById("p1");
  assert.deepEqual(sentTo(), ["p1>x"]);
  await applyResults("p1", "sp", [{ accountId: "spc_x", status: "success" }]);
  assert.equal(account().loginFailedAt, null);
});
