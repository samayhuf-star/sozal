import assert from "node:assert/strict";
import test from "node:test";

import { openApiAuth, postJson } from "./testing/api";
import { stubModules } from "./testing/harness";
import { publisherHarness } from "./testing/publisher";

const t = publisherHarness();
stubModules({ "@/lib/api-auth": openApiAuth });

const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString();

/** Both ways to create a post by API must treat `accountIds` the same. */
const routes = {
  "/posts": async () => (await import("../app/api/v1/posts/route")).POST,
  "/schedule": async () => (await import("../app/api/v1/schedule/route")).POST,
};

for (const [name, load] of Object.entries(routes)) {
  const create = async (extra: Record<string, unknown>) => {
    t.db.tables = {};
    t.brand("w1");
    t.brand("w2");
    t.account("fb", "w1");
    t.account("x", "w1", { platform: "X" });
    t.account("theirs", "w2");
    const POST = await load();
    const response = await POST(postJson({ brandId: "w1", caption: "Hello", intent: "schedule", scheduledAt: tomorrow(), ...extra }), {});
    return { status: response.status, targets: t.db.rows("postTarget").map((target) => target.socialAccountId).sort(), posts: t.db.rows("post").length };
  };

  test(`${name}: one requested account gives one target`, async () => {
    assert.deepEqual(await create({ accountIds: ["fb"] }), { status: 201, targets: ["fb"], posts: 1 });
    assert.deepEqual((await create({ accountIds: ["fb", "fb"] })).targets, ["fb"]);
  });

  test(`${name}: another brand's account is refused and nothing is saved`, async () => {
    assert.deepEqual(await create({ accountIds: ["fb", "theirs"] }), { status: 400, targets: [], posts: 0 });
    if (name === "/posts") assert.deepEqual(await create({ accountIds: ["theirs"], intent: "draft" }), { status: 400, targets: [], posts: 0 });
  });

  test(`${name}: a value that is not a list is refused instead of posting everywhere`, async () => {
    assert.equal((await create({ accountIds: "fb" })).status, 400);
  });

  test(`${name}: without accountIds every connected account is used, as before`, async () => {
    assert.deepEqual((await create({})).targets, ["fb", "x"]);
    assert.deepEqual((await create({ accountIds: [] })).targets, ["fb", "x"]);
  });
}

test("a dated draft for chosen accounts is still scheduled when the brand approves automatic posts", async () => {
  t.db.tables = {};
  Object.assign(t.brand("w1"), { autopilotAutoApprove: true });
  t.account("fb", "w1");
  t.account("x", "w1", { platform: "X" });
  const POST = await routes["/posts"]();
  await POST(postJson({ brandId: "w1", caption: "Hello", intent: "draft", scheduledAt: tomorrow(), accountIds: ["fb"] }), {});
  assert.equal(t.db.rows("post")[0].status, "SCHEDULED");
  assert.deepEqual(t.db.rows("postTarget").map((target) => target.socialAccountId), ["fb"]);
});
