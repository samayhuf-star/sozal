import assert from "node:assert/strict";
import test from "node:test";

import { stubModules } from "../testing/harness";
import { publisherHarness } from "../testing/publisher";

const { db } = publisherHarness();
let runs = 0;
stubModules({ "@/lib/youtube/share": { shareNewVideos: async () => ((runs += 1), { shared: 1, skipped: 0 }) } });

test("a failed run of the video-sharing job is retried", async () => {
  db.add("jobRun", { id: "r1", name: "share-new-videos", status: "FAILED", attempts: 1, maxAttempts: 4, payload: null, workspaceId: null, nextRunAt: new Date() });
  const { executeJobRun, isRetryable } = await import("./orchestrator");
  assert.equal(await isRetryable("share-new-videos"), true);
  assert.equal(await executeJobRun("r1"), "SUCCEEDED");
  assert.equal(runs, 1);
  assert.deepEqual(db.get("jobRun", "r1").result, { shared: 1, skipped: 0 });
});
