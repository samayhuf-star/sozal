import assert from "node:assert/strict";
import test from "node:test";

import { stubModules } from "./testing/harness";
import { publisherHarness } from "./testing/publisher";

const t = publisherHarness();
stubModules({
  "next/cache": { revalidatePath: () => undefined },
  "@/lib/auth": { requireUser: async () => ({ id: "u1" }), hasRole: () => true, resolveWorkspace: async () => ({ memberships: [{ workspaceId: "w1", role: "EDITOR" }] }) },
});
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

test("a post cannot be dragged to a day that has passed", async () => {
  const { reschedulePost } = await import("../actions/posts");
  for (const status of ["SCHEDULED", "FAILED", "DRAFT"]) {
    t.db.tables = {};
    t.brand("w1");
    t.account("fb", "w1");
    const scheduledAt = new Date(Date.now() + 2 * 86_400_000);
    t.duePost("p1", "w1", ["fb"], { status, scheduledAt });

    const past = await reschedulePost("p1", day(-1));
    assert.equal(past.ok, false);
    assert.match(String("error" in past && past.error), /already passed/);
    assert.deepEqual([t.db.get("post", "p1").status, t.db.get("post", "p1").scheduledAt], [status, scheduledAt]);

    assert.deepEqual(await reschedulePost("p1", day(5)), { ok: true });
    assert.equal((t.db.get("post", "p1").scheduledAt as Date).toISOString().slice(0, 10), day(5));
  }
  assert.equal(t.sent.length, 0);
});
