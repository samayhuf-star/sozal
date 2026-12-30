import assert from "node:assert/strict";
import test from "node:test";

import { stubModules } from "./testing/harness";
import { publisherHarness } from "./testing/publisher";

/** The Retry button: the dashboard actions on the real publisher. */
const t = publisherHarness();
const refreshed: string[] = [];
stubModules({
  "next/cache": { revalidatePath: (path: string) => refreshed.push(path) },
  "@/lib/auth": {
    requireUser: async () => ({ id: "u1" }),
    hasRole: () => true,
    resolveWorkspace: async () => ({ memberships: [{ workspaceId: "w1", role: "OWNER" }] }),
  },
  "@/lib/audit": { audit: async () => undefined },
  "@/lib/post-approval": { recordApproval: async () => ({ youtubeHeld: false }) },
  "@/lib/failed-posts": { failedScope: async () => ({ editableIds: ["w1"], scopeIds: ["w1"] }) },
});

function failedPost(sendAttemptedAt: Date | null) {
  t.db.tables = {};
  t.sent.length = 0;
  t.remote.length = 0;
  refreshed.length = 0;
  t.brand("w1");
  t.account("fb", "w1");
  t.duePost("p1", "w1", ["fb"], { status: "FAILED", sendAttemptedAt, failureDismissedAt: new Date() });
  t.target("p1", "fb").status = "FAILED";
}

test("Retry says why a held post was not sent, and shows it again when it was hidden", async () => {
  const { retryFailedPost } = await import("../actions/failed-posts");
  failedPost(new Date(Date.now() - 24 * 60 * 60_000));
  const result = await retryFailedPost("p1");
  assert.equal(result.ok, false);
  assert.match(String("error" in result && result.error), /could not confirm whether this was already posted.*Check the network first/);
  assert.equal(t.sent.length, 0);
  assert.equal(t.db.get("post", "p1").failureDismissedAt, null);
  assert.ok(refreshed.includes("/dashboard/upcoming"));
});

test("Retry sends a post that was never tried before", async () => {
  const { retryFailedPost } = await import("../actions/failed-posts");
  failedPost(null);
  assert.deepEqual(await retryFailedPost("p1"), { ok: true });
  assert.equal(t.sent.length, 1);
});
