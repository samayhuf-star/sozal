import assert from "node:assert/strict";
import test from "node:test";

import type { RemoteAccount } from "@/lib/postforme/types";

import { stubModules } from "./testing/harness";
import { publisherHarness } from "./testing/publisher";

const t = publisherHarness();
stubModules({
  "next/headers": { cookies: async () => ({}) },
  "next/cache": { revalidatePath: () => undefined },
  "@/lib/auth": {
    requireUser: async () => ({ id: "u1" }),
    hasRole: () => true,
    resolveWorkspace: async () => {
      const memberships = ["wa", "wb"].map((id) => ({ workspaceId: id, role: "OWNER", workspace: t.db.get("workspace", id) }));
      return { current: memberships[0], memberships };
    },
  },
});

/** The page as Post for Me reports it: `externalId` is the brand it belongs to. */
const remote = (externalId: string): RemoteAccount => ({ id: "spc_page", platform: "facebook", displayName: "Krosz Visa", username: "kroszvisa", externalId, status: "connected" });
const serve = (externalId: string) => Object.assign(t.adapter, { listAccounts: async () => ({ accounts: [remote(externalId)], complete: true }), getAccount: async () => remote(externalId) });

function reset() {
  t.db.tables = {};
  t.sent.length = 0;
  t.brand("wa");
  t.brand("wb");
  t.db.add("workspaceMember", { workspaceId: "wa", userId: "u1", role: "OWNER" });
  t.account("page", "wa", { username: "kroszvisa", displayName: "Krosz Visa" });
  t.duePost("next", "wa", ["page"], { scheduledAt: new Date(Date.now() + 86_400_000) });
  t.duePost("sent", "wa", ["page"], { status: "PUBLISHED" });
  t.target("sent", "page").status = "PUBLISHED";
}

const crossBrand = () =>
  t.db.rows("postTarget").filter((target) => target.status !== "PUBLISHED" && t.db.get("socialAccount", String(target.socialAccountId)).workspaceId !== t.db.get("post", String(target.postId)).workspaceId);

const movers: Record<string, () => Promise<unknown>> = {
  "account sync": async () => (await import("./sync-accounts")).reconcileSocialAccounts(),
  "connecting the account": async () => (await import("../actions/accounts")).importLiveAccounts(["spc_page"]),
};

for (const [name, move] of Object.entries(movers)) {
  test(`${name}: scheduled posts do not follow an account to another brand`, async () => {
    reset();
    serve("wb");
    await move();
    assert.equal(t.db.get("socialAccount", "page").workspaceId, "wb");
    assert.deepEqual(crossBrand(), []);
    const left = t.db.get("socialAccount", String(t.target("next", "page").socialAccountId));
    assert.equal(left.health, "DISCONNECTED");
    assert.equal(left.postformeAccountId, null);
    assert.equal(left.healthDetail, "Moved to another brand.");
    assert.equal(t.target("sent", "page").socialAccountId, "page", "history stays with the account");
    const notice = t.db.rows("notification")[0];
    assert.equal(notice?.workspaceId, "wa");
    assert.match(String(notice?.body), /^1 upcoming post in this brand/);
  });
}

// Account sync also repoints scheduled and draft posts from a disconnected copy on its own, so only connecting the account
// shows that the move itself brings every unsent post back, failed ones included.
for (const [name, move] of Object.entries(movers)) {
  test(`${name}: an account that comes back gets its unsent posts back, without leftover copies`, async () => {
    reset();
    t.duePost("failed", "wa", ["page"], { status: "FAILED", scheduledAt: null });
    t.target("failed", "page").status = "FAILED";
    const unsent = ["next", "failed"];
    for (const brand of ["wb", "wa", "wb", "wa"]) {
      serve(brand);
      await move();
      assert.deepEqual(crossBrand(), []);
      assert.equal(t.target("sent", "page").socialAccountId, "page", "history stays with the account");
      for (const id of unsent) {
        const rows = t.db.rows("postTarget").filter((target) => target.postId === id);
        assert.equal(rows.length, 1, `${id} keeps exactly one target`);
        if (brand === "wb") assert.notEqual(rows[0].socialAccountId, "page", `${id} does not go with the account`);
        else assert.equal(rows[0].socialAccountId, "page", `${id} returns with the account`);
      }
    }
    assert.equal(t.db.rows("socialAccount").length, 2);
  });
}

test("a post already pointing at the old copy does not break the move", async () => {
  reset();
  t.account("copy", "wa", { username: "kroszvisa", postformeAccountId: null, health: "DISCONNECTED", disconnectedAt: new Date(), healthDetail: "Moved to another brand." });
  t.db.add("postTarget", { postId: "next", socialAccountId: "copy", status: "SCHEDULED" });
  serve("wb");
  await movers["account sync"]();
  assert.equal(t.db.get("socialAccount", "page").workspaceId, "wb");
  assert.deepEqual(t.db.rows("postTarget").filter((target) => target.postId === "next").map((target) => target.socialAccountId), ["copy"]);
});

test("the health check does not bring back a row whose account moved to another brand", async () => {
  reset();
  t.account("dup", "wb", { postformeAccountId: "spc_page", health: "DISCONNECTED", disconnectedAt: new Date(), healthDetail: "Moved to another brand." });
  serve("wa");
  await (await import("./account-health-check")).checkAccountHealth({ force: true });
  assert.equal(t.db.get("socialAccount", "dup").health, "DISCONNECTED");
});
