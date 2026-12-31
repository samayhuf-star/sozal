import assert from "node:assert/strict";
import test from "node:test";

import { openApiAuth, postJson } from "./testing/api";
import { stubModules } from "./testing/harness";
import { publisherHarness } from "./testing/publisher";

const t = publisherHarness();
stubModules({ "@/lib/api-auth": openApiAuth });

const at = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

function reset(status = "SCHEDULED") {
  t.db.tables = {};
  t.brand("w1");
  t.account("fb", "w1");
  t.account("x", "w1", { platform: "X" });
  t.account("li", "w1", { platform: "LINKEDIN" });
  t.duePost("p1", "w1", ["fb", "x"], { status, scheduledAt: new Date(at(1)), countedAt: new Date() });
  Object.assign(t.target("p1", "fb"), { captionOverride: "For Facebook", linkUrl: "https://example.test/q" });
  // Stored out of order on purpose: sortOrder decides the carousel.
  for (const [id, sortOrder] of [["m3", 2], ["m1", 0], ["m2", 1]] as const) {
    t.db.add("mediaAsset", { id, workspaceId: "w1" });
    t.db.add("postMedia", { postId: "p1", mediaAssetId: id, sortOrder });
  }
}

async function reschedule(body: Record<string, unknown> = {}) {
  const { POST } = await import("../app/api/v1/posts/[id]/schedule/route");
  return POST(postJson({ scheduledAt: at(3), ...body }), { params: Promise.resolve({ id: "p1" }) });
}

const targets = () => t.db.rows("postTarget").map((row) => [row.id, row.socialAccountId, row.captionOverride, row.linkUrl, row.status]);
const media = () => [...t.db.rows("postMedia")].sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder)).map((row) => row.mediaAssetId);

test("rescheduling keeps the post's accounts, their own captions and links, and the media order", async () => {
  reset();
  const before = targets();
  assert.equal((await reschedule()).status, 200);
  assert.deepEqual(targets(), before);
  assert.deepEqual(media(), ["m1", "m2", "m3"]);
  assert.ok((t.db.get("post", "p1").scheduledAt as Date).getTime() > Date.now() + 2 * 86_400_000);
});

test("rescheduling a failed post puts its accounts back in line", async () => {
  reset("FAILED");
  for (const id of ["fb", "x"]) Object.assign(t.target("p1", id), { status: "FAILED", failureReason: "No" });
  await reschedule();
  assert.deepEqual(targets().map((row) => [row[1], row[4]]), [["fb", "SCHEDULED"], ["x", "SCHEDULED"]]);
  assert.equal(t.target("p1", "fb").failureReason, null);
});

test("a post without accounts still gets automatic ones, and one whose accounts are all disconnected is refused", async () => {
  reset("DRAFT");
  t.db.tables.postTarget = [];
  await reschedule();
  assert.deepEqual(targets().map((row) => row[1]).sort(), ["fb", "li", "x"]);

  reset();
  for (const id of ["fb", "x"]) Object.assign(t.db.get("socialAccount", id), { health: "DISCONNECTED", disconnectedAt: new Date() });
  const before = String(t.db.get("post", "p1").scheduledAt);
  assert.equal((await reschedule()).status, 400);
  assert.equal(String(t.db.get("post", "p1").scheduledAt), before);
});

test("editing a post by API without naming accounts keeps the ones it has", async () => {
  reset();
  const { POST } = await import("../app/api/v1/posts/route");
  const response = await POST(postJson({ brandId: "w1", postId: "p1", caption: "New text", intent: "schedule", scheduledAt: at(3), overrides: [{ accountId: "x", caption: "For X" }] }), {});
  assert.equal(response.status, 200);
  assert.equal(t.db.get("post", "p1").caption, "New text");
  assert.deepEqual(targets().map((row) => row.slice(1, 3)), [["fb", "For Facebook"], ["x", "For X"]]);
});
