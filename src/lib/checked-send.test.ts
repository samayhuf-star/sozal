import assert from "node:assert/strict";
import test from "node:test";

import { stubModules } from "./testing/harness";
import { publisherHarness } from "./testing/publisher";

/** "I checked, it is not there. Send it": from the dashboard action to Post for Me, with made-up answers. */
const t = publisherHarness();
const MINUTE = 60_000;
const real = { createPost: t.adapter.createPost!, findPosts: t.adapter.findPosts!, getPostResults: t.adapter.getPostResults! };
let editable = ["w1"];
let youtubeApproved = true;
stubModules({
  "next/cache": { revalidatePath: () => undefined },
  "@/lib/auth": {
    requireUser: async () => ({ id: "u1" }),
    hasRole: () => true,
    resolveWorkspace: async () => ({ memberships: editable.map((workspaceId) => ({ workspaceId, role: "EDITOR" })) }),
  },
  "@/lib/post-approval": { recordApproval: async () => ({ youtubeHeld: false }) },
  "@/lib/failed-posts": { failedScope: async () => ({ editableIds: editable, scopeIds: editable }), undismissedFailedWhere: () => ({ status: { in: ["FAILED", "PARTIAL"] } }) },
  "@/lib/youtube/gate": { isPostYoutubeApproved: async () => youtubeApproved, youtubeUploadExtras: async () => undefined },
});

const HELD = /could not confirm whether this was already posted/;
const post = () => t.db.get("post", "p1");
const attempt = () => (post().sendAttemptedAt as Date).toISOString();
const sentTo = () => t.sent.map((item) => item.accountIds.join("+"));
const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE);
const ok = (id: string) => ({ accountId: `spc_${id}`, status: "success" as const, platformUrl: `https://network.test/${id}` });
const no = (id: string) => ({ accountId: `spc_${id}`, status: "failed" as const, error: "Video too long" });

const press = async (ids: string[], attemptAt = attempt()) =>
  (await import("../actions/failed-posts")).sendCheckedAccounts("p1", { targetIds: ids.map((id) => `p1:${id}`), attemptAt });
const refused = async (ids: string[], why: RegExp, attemptAt?: string) => {
  const result = await press(ids, attemptAt);
  assert.equal(result.ok, false);
  assert.match(String("error" in result && result.error), why);
};
const isHeld = (id: string) => {
  assert.equal(t.target("p1", id).status, "FAILED");
  assert.match(String(t.target("p1", id).failureReason), HELD);
};
/** Everything that sends without a person confirming: Retry in the dashboard, Retry in the API, Retry all, and the jobs. */
async function everythingElse() {
  await (await import("../actions/failed-posts")).retryFailedPost("p1");
  await (await import("./post-retry")).retryFailedPostById("p1");
  await (await import("../actions/failed-posts")).retryAllFailedPosts();
  const { reconcileStuckTargets, sweepDuePosts, syncPublishingPosts } = await import("./publishing");
  await reconcileStuckTargets();
  await sweepDuePosts();
  await syncPublishingPosts();
}
/** Post for Me answers for the newest send. */
async function answer(...results: ReturnType<typeof ok | typeof no>[]) {
  Object.assign(t.remote.at(-1)!, { status: "processed", results });
  post().updatedAt = ago(1);
  await (await import("./publishing")).syncPublishingPosts();
}

/** An hour ago p1 was sent to both accounts and no answer came. Post for Me does not show it, so both are held. */
async function lostPost(accounts = ["fb", "x"]) {
  t.db.tables = {};
  t.sent.length = 0;
  t.remote.length = 0;
  t.emails.length = 0;
  Object.assign(t.adapter, real);
  editable = ["w1"];
  youtubeApproved = true;
  t.brand("w1");
  t.brand("w2");
  for (const id of accounts) t.account(id, "w1", { platform: { fb: "FACEBOOK", x: "X", li: "LINKEDIN", yt: "YOUTUBE" }[id] });
  t.duePost("p1", "w1", accounts);
  t.adapter.createPost = async () => { throw new Error("fetch failed"); };
  await (await import("./publishing")).publishPost("p1");
  Object.assign(t.adapter, real);
  Object.assign(post(), { sendAttemptedAt: ago(60), scheduledAt: ago(60) });
  accounts.forEach(isHeld);
}

test("only the picked account is sent, and the others stay held whatever happens next", async () => {
  await lostPost();
  assert.deepEqual(await press(["fb"]), { ok: true });
  assert.deepEqual(sentTo(), ["spc_fb"]);
  isHeld("x");
  await answer(ok("fb"));
  assert.deepEqual([post().status, t.target("p1", "fb").status], ["PARTIAL", "PUBLISHED"]);
  isHeld("x");

  // The new send is there now. That must not make the old one look settled for x.
  await everythingElse();
  assert.deepEqual(sentTo(), ["spc_fb"]);
  isHeld("x");

  post().sendAttemptedAt = ago(10);
  const [entry] = t.db.rows("auditLog");
  Object.assign(entry.metadata as object, { at: attempt() });
  t.remote[0].createdAt = ago(10);
  assert.deepEqual(await press(["x"]), { ok: true });
  assert.deepEqual(sentTo(), ["spc_fb", "spc_x"]);
});

test("the others stay held when the clock at Post for Me is behind", async () => {
  await lostPost();
  assert.deepEqual(await press(["fb"]), { ok: true });
  t.remote[0].createdAt = new Date((post().sendAttemptedAt as Date).getTime() - 90_000);
  await answer(ok("fb"));
  await everythingElse();
  assert.deepEqual(sentTo(), ["spc_fb"]);
  isHeld("x");
});

test("nothing is sent when no account is picked", async () => {
  await lostPost();
  await refused([], /Pick the accounts/);
  assert.deepEqual(sentTo(), []);
});

test("two picked accounts go out together, the third stays held", async () => {
  await lostPost(["fb", "x", "li"]);
  assert.deepEqual(await press(["fb", "li"]), { ok: true });
  assert.deepEqual(sentTo(), ["spc_fb+spc_li"]);
  isHeld("x");
});

const NOT_ALLOWED: [string, RegExp, () => void][] = [
  ["already went out", /already has this post/, () => Object.assign(t.target("p1", "fb"), { status: "PUBLISHED", failureReason: null })],
  ["failed for another reason", /not waiting for a check/, () => Object.assign(t.target("p1", "fb"), { failureReason: "Video too long" })],
  ["belongs to another brand now", /another brand/, () => Object.assign(t.db.get("socialAccount", "fb"), { workspaceId: "w2" })],
  ["is disconnected", /not connected/, () => Object.assign(t.db.get("socialAccount", "fb"), { health: "DISCONNECTED", disconnectedAt: new Date() })],
  ["needs a new login", /new login/, () => Object.assign(t.db.get("socialAccount", "fb"), { loginFailedAt: new Date(), loginFailedReason: "Request failed with code 401 - Unauthorized" })],
  ["was taken off the post", /no longer on this post/, () => { t.db.tables.postTarget = t.db.rows("postTarget").filter((target) => target.socialAccountId !== "fb"); }],
];
for (const [name, why, change] of NOT_ALLOWED) {
  test(`nothing is sent to an account that ${name}, even when the page still offered it`, async () => {
    await lostPost();
    const emails = t.emails.length;
    change();
    await refused(["fb"], why);
    // Picked together with one that is fine: the whole press is refused.
    await refused(["x", "fb"], why);
    assert.deepEqual(sentTo(), []);
    assert.equal(post().status, "FAILED");
    assert.equal(t.emails.length, emails);
    isHeld("x");
  });
}

test("a YouTube video still needs its approval", async () => {
  await lostPost(["yt", "x"]);
  youtubeApproved = false;
  await refused(["yt"], /approval/);
  assert.deepEqual(sentTo(), []);
  isHeld("yt");
});

test("Post for Me is asked again at the moment of sending", async () => {
  const lost = (results: object[], status = "processed") =>
    t.remote.push({ id: "sp_lost", postId: "p1", status, createdAt: ago(60), accountIds: ["spc_fb", "spc_x"], results } as (typeof t.remote)[number]);

  await lostPost();
  lost([ok("fb")]);
  await refused(["fb"], /already has this post/);
  assert.deepEqual([post().status, t.target("p1", "fb").status], ["PARTIAL", "PUBLISHED"]);

  await lostPost();
  lost([no("fb")]);
  await refused(["fb"], /clearly failed.*Use Retry/);

  await lostPost();
  lost([], "processing");
  await refused(["fb"], /still being sent/);
  assert.equal(post().status, "PUBLISHING");

  await lostPost();
  t.adapter.findPosts = async () => { throw new Error("Post for Me 500"); };
  await refused(["fb"], /could not reach Post for Me/);
  assert.equal(post().status, "FAILED");

  assert.deepEqual(sentTo(), []);
});

test("two presses, an old tab, or a press during the recovery send once", async () => {
  await lostPost();
  const seen = attempt();
  const both = await Promise.all([press(["fb"], seen), press(["fb"], seen)]);
  assert.equal(both.filter((result) => result.ok).length, 1);
  assert.deepEqual(sentTo(), ["spc_fb"]);
  await answer(ok("fb"));
  // The old tab still offers both accounts.
  await refused(["fb"], /changed since you opened the page/, seen);
  await refused(["x"], /changed since you opened the page/, seen);

  await lostPost();
  Object.assign(post(), { status: "PUBLISHING", updatedAt: ago(20) });
  await Promise.all([everythingElse(), press(["fb"]), press(["fb"])]);
  assert.ok(sentTo().length <= 1);
  assert.ok(!sentTo().join().includes("spc_x"));

  await lostPost();
  await Promise.all([press(["fb"]), everythingElse(), press(["fb"])]);
  assert.ok(sentTo().length <= 1);
  assert.ok(!sentTo().join().includes("spc_x"));
});

test("a confirmed send without a clear answer is held again", async () => {
  await lostPost();
  const seen = attempt();
  t.adapter.createPost = async () => { throw new Error("fetch failed"); };
  await refused(["fb"], HELD);
  Object.assign(t.adapter, real);
  isHeld("fb");
  isHeld("x");
  await refused(["fb"], /changed since/, seen);
  await refused(["fb"], /less than 3 minutes ago/);
  await everythingElse();
  assert.deepEqual(sentTo(), []);
  isHeld("fb");
});

test("a confirmed send that Post for Me turns down does not free the account for Retry", async () => {
  await lostPost();
  t.adapter.createPost = async () => { throw Object.assign(new Error("Post for Me 400: bad media"), { status: 400 }); };
  await refused(["fb"], /400: bad media/);
  Object.assign(t.adapter, real);
  await everythingElse();
  assert.deepEqual(sentTo(), []);
  isHeld("fb");
  isHeld("x");
});

test("a confirmed send that clearly fails can be retried as usual, without the held account", async () => {
  await lostPost();
  await press(["fb"]);
  await answer(no("fb"));
  assert.equal(t.target("p1", "fb").failureReason, "Video too long");
  await (await import("../actions/failed-posts")).retryFailedPost("p1");
  assert.deepEqual(sentTo(), ["spc_fb", "spc_fb"]);
  isHeld("x");
});

test("a finished post without a result: the checked account is sent, the other silent one stays held", async () => {
  await lostPost(["fb", "x", "li"]);
  t.remote.push({ id: "sp_lost", postId: "p1", status: "processed", createdAt: ago(60), accountIds: ["spc_fb", "spc_x", "spc_li"], results: [no("li")] });
  assert.deepEqual(await press(["fb"]), { ok: true });
  assert.deepEqual(sentTo(), ["spc_fb"]);
  await answer(ok("fb"));
  await everythingElse();
  assert.ok(!sentTo().join().includes("spc_x"));
  isHeld("x");
});

test("a server stop right after confirming leaves both accounts held", async () => {
  await lostPost();
  const earlierAt = attempt();
  Object.assign(post(), { status: "PUBLISHING", sendAttemptedAt: ago(20), updatedAt: ago(20) });
  t.db.add("auditLog", { entityType: "post", entityId: "p1", action: "post.checked_send", metadata: { at: attempt(), earlierAt, accounts: ["fb"], names: [], stillHeld: ["x"] } });
  await everythingElse();
  assert.deepEqual(sentTo(), []);
  isHeld("fb");
  isHeld("x");
});

test("only someone who may edit this brand can confirm, and it is written down", async () => {
  await lostPost();
  editable = ["w2"];
  await refused(["fb"], /not found, or you have view-only access/);
  assert.deepEqual([sentTo(), t.db.rows("auditLog").length], [[], 0]);
  editable = ["w1"];
  const earlierAt = attempt();
  await press(["fb"]);
  const [entry] = t.db.rows("auditLog");
  assert.deepEqual([entry.actorId, entry.entityId, entry.action], ["u1", "p1", "post.checked_send"]);
  assert.deepEqual(entry.metadata, { at: attempt(), earlierAt, accounts: ["fb"], names: ["Facebook fb"], stillHeld: ["x"] });
});
