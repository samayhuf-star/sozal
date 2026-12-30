import assert from "node:assert/strict";
import test from "node:test";

import { stubModules } from "../testing/harness";
import { publisherHarness } from "../testing/publisher";

/** Autopilot makes one GIF post for the networks that take GIFs and one video post for the rest. */
const t = publisherHarness();
stubModules({
  "@/lib/autopilot/render": { renderGif: async () => ({ gif: Buffer.from("gif"), mp4: Buffer.from("mp4") }), renderCarousel: async () => [], renderVideo: async () => Buffer.from("mp4") },
  "@/lib/api-media": {
    storeApiMedia: async (input: { workspaceId: string; contentType: string }) => ({
      ok: true,
      media: t.db.add("mediaAsset", { workspaceId: input.workspaceId, kind: input.contentType.startsWith("video/") ? "VIDEO" : "IMAGE", contentType: input.contentType, status: "ready" }),
    }),
  },
  "@/lib/limits": { rollUsagePeriod: async () => undefined },
});

async function run(approve: boolean) {
  t.db.tables = {};
  Object.assign(t.brand("w1"), { autopilotAutoApprove: approve, logoUrl: null });
  t.account("x", "w1", { platform: "X" });
  t.account("fb", "w1");
  t.account("ig", "w1", { platform: "INSTAGRAM" });
  t.account("li", "w1", { platform: "LINKEDIN" });
  const scheduledLocal = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 16);
  const plan = [{ index: 0, kind: "GIF", scheduledLocal, title: "Hello", caption: "Hello there", hashtags: [], slides: [], topic: "", imagePrompt: "", videoPrompt: "" }];
  t.db.add("autopilotBatch", { id: "b1", workspaceId: "w1", createdById: null, status: "QUEUED", spentCents: 0, plan, settings: { mode: "MIX", look: "TEMPLATE", count: 1, timezone: "UTC", colors: [], notes: "" } });
  await (await import("./engine")).runAutopilotBatch("b1");
  assert.equal(t.db.get("autopilotBatch", "b1").status, "READY");
}
const split = () =>
  t.db.rows("post").map((post) => {
    const media = t.db.rows("postMedia").filter((item) => item.postId === post.id).map((item) => t.db.get("mediaAsset", String(item.mediaAssetId)).contentType);
    const accounts = t.db.rows("postTarget").filter((target) => target.postId === post.id).map((target) => String(target.socialAccountId)).sort();
    return `${media} -> ${accounts} ${post.status}`;
  }).sort();

test("each network gets the post in one format only", async () => {
  await run(false);
  assert.deepEqual(split(), ["image/gif -> fb,x DRAFT", "video/mp4 -> ig,li DRAFT"]);
  const { scheduleAutopilotBatch } = await import("./engine");
  assert.deepEqual(await scheduleAutopilotBatch("b1", "w1", null), { scheduled: 2, problems: [] });
  assert.deepEqual(split(), ["image/gif -> fb,x SCHEDULED", "video/mp4 -> ig,li SCHEDULED"]);
});

test("a brand that approves automatic posts still gets them scheduled at once", async () => {
  await run(true);
  assert.deepEqual(split(), ["image/gif -> fb,x SCHEDULED", "video/mp4 -> ig,li SCHEDULED"]);
});
