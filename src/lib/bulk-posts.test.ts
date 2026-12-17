import assert from "node:assert/strict";
import test from "node:test";

import { bulkRequestSchema, planBulk, shiftInstant, spreadTimes, summarizePlans, type PlanAccount, type PlanContext, type PlanPost } from "./bulk-posts";

const NOW = new Date("2026-12-17T12:00:00Z");
const TZ = "Asia/Kolkata";

function post(id: string, over: Partial<PlanPost> = {}): PlanPost {
  return {
    id,
    workspaceId: "w1",
    status: "SCHEDULED",
    scheduledAt: new Date("2026-12-20T04:30:00Z"), // 10:00 IST
    createdAt: new Date("2026-12-01T00:00:00Z"),
    timezone: TZ,
    caption: "Hello world",
    jobId: `job-${id}`,
    postformePostId: null,
    targets: [{ accountId: "a-ig", platform: "INSTAGRAM", captionOverride: null, status: "SCHEDULED" }],
    ...over,
  };
}

const accounts: PlanAccount[] = [
  { id: "a-ig", workspaceId: "w1", platform: "INSTAGRAM", health: "HEALTHY", disconnectedAt: null, postformeAccountId: "pfm1" },
  { id: "a-x", workspaceId: "w1", platform: "X", health: "EXPIRING", disconnectedAt: null, postformeAccountId: "pfm2" },
  { id: "a-dead", workspaceId: "w1", platform: "LINKEDIN", health: "DISCONNECTED", disconnectedAt: new Date(), postformeAccountId: "pfm3" },
  { id: "a-other", workspaceId: "w2", platform: "FACEBOOK", health: "HEALTHY", disconnectedAt: null, postformeAccountId: "pfm4" },
];

const context: PlanContext = { now: NOW, accounts, occupied: new Map() };

function plan(posts: PlanPost[], action: unknown, ctx: PlanContext = context) {
  const parsed = bulkRequestSchema.parse({ postIds: posts.map((p) => p.id), action });
  return planBulk(parsed, posts, ctx);
}

test("schema: max 200 ids, requires ids, rejects unknown actions and empty shifts", () => {
  const ids = Array.from({ length: 201 }, (_, i) => `p${i}`);
  assert.equal(bulkRequestSchema.safeParse({ postIds: ids, action: { type: "to_draft" } }).success, false);
  assert.equal(bulkRequestSchema.safeParse({ postIds: [], action: { type: "to_draft" } }).success, false);
  assert.equal(bulkRequestSchema.safeParse({ postIds: ["a"], action: { type: "delete" } }).success, false);
  assert.equal(bulkRequestSchema.safeParse({ postIds: ["a"], action: { type: "shift" } }).success, false);
  assert.equal(bulkRequestSchema.safeParse({ postIds: ["a"], action: { type: "edit" } }).success, false);
  assert.equal(bulkRequestSchema.safeParse({ postIds: ["a"], action: { type: "schedule_drafts" } }).success, false);
  const ok = bulkRequestSchema.parse({ postIds: ["a"], action: { type: "to_draft" } });
  assert.equal(ok.dryRun, false);
});

test("shift by days keeps the local wall time across DST", () => {
  // 10:00 New York on Sat 7 Mar 2026 (EST); +1 day crosses the DST change, so still 10:00 local (EDT).
  const start = new Date("2026-03-07T15:00:00Z");
  const next = shiftInstant(start, { days: 1 }, "America/New_York");
  assert.equal(next.toISOString(), "2026-03-08T14:00:00.000Z");
  assert.equal(shiftInstant(start, { hours: -2, minutes: 30 }, "America/New_York").toISOString(), "2026-03-07T13:30:00.000Z");
});

test("shift moves scheduled posts and re-enqueues; past results are skipped", () => {
  const [moved, past] = plan([post("p1"), post("p2", { scheduledAt: new Date("2026-12-17T12:10:00Z") })], { type: "shift", days: -1 });
  assert.equal(moved.outcome, "update");
  assert.equal(moved.after.scheduledAt, "2026-12-19T04:30:00.000Z");
  assert.equal(moved.write?.enqueueJob, true);
  assert.equal(moved.write?.cancelJob, false);
  assert.equal(past.outcome, "skip");
  assert.match(past.reason ?? "", /past/);
});

test("shift keeps drafts as drafts and skips undated posts", () => {
  const [draft, undated] = plan([post("d1", { status: "DRAFT", jobId: null }), post("d2", { status: "DRAFT", scheduledAt: null, jobId: null })], { type: "shift", hours: 5 });
  assert.equal(draft.after.status, "DRAFT");
  assert.equal(draft.write?.enqueueJob, false);
  assert.equal(undated.outcome, "skip");
});

test("never touches PUBLISHED, PUBLISHING or PARTIAL posts", () => {
  for (const status of ["PUBLISHED", "PUBLISHING", "PARTIAL"]) {
    for (const action of [{ type: "shift", days: 1 }, { type: "to_draft" }, { type: "edit", caption: { mode: "append", text: "x" } }, { type: "schedule_drafts", slots: ["10:00"] }]) {
      const [result] = plan([post("p", { status })], action);
      assert.equal(result.outcome, "skip", `${status} ${JSON.stringify(action)}`);
      assert.equal(result.write, undefined);
    }
  }
});

test("posts already handed to Post for Me are skipped unless failed", () => {
  const [handed] = plan([post("p", { postformePostId: "pfm" })], { type: "to_draft" });
  assert.equal(handed.outcome, "skip");
  const [failed] = plan([post("f", { status: "FAILED", postformePostId: "pfm" })], { type: "to_draft" });
  assert.equal(failed.outcome, "update");
  assert.equal(failed.write?.clearPostformeId, true);
});

test("to_draft cancels the job, clears the date and keeps content", () => {
  const [result] = plan([post("p1")], { type: "to_draft" });
  assert.equal(result.outcome, "update");
  assert.equal(result.write?.status, "DRAFT");
  assert.equal(result.write?.scheduledAt, null);
  assert.equal(result.write?.cancelJob, true);
  assert.equal(result.write?.caption, "Hello world");
  assert.deepEqual(result.after.targetAccountIds, ["a-ig"]);
  const [again] = plan([post("p2", { status: "DRAFT", scheduledAt: null, jobId: null })], { type: "to_draft" });
  assert.equal(again.outcome, "unchanged");
});

test("spread: even spacing, ordered by current date, per brand, window end enforced", () => {
  const posts = [
    post("late", { scheduledAt: new Date("2026-12-30T04:30:00Z") }),
    post("early", { scheduledAt: new Date("2026-12-19T04:30:00Z") }),
    post("mid", { scheduledAt: new Date("2026-12-25T04:30:00Z") }),
  ];
  const results = plan(posts, { type: "spread", start: "2026-12-21T09:00", spacingMinutes: 180 });
  const byId = Object.fromEntries(results.map((r) => [r.postId, r.after.scheduledAt]));
  assert.equal(byId.early, "2026-12-21T03:30:00.000Z");
  assert.equal(byId.mid, "2026-12-21T06:30:00.000Z");
  assert.equal(byId.late, "2026-12-21T09:30:00.000Z");
  const tight = plan(posts, { type: "spread", start: "2026-12-21T09:00", end: "2026-12-21T12:00", spacingMinutes: 180 });
  assert.equal(tight.filter((r) => r.outcome === "skip").length, 1);
  assert.deepEqual(spreadTimes(3, { start: "2026-12-21T09:00", spacingMinutes: 60 }, TZ).map((d) => d.toISOString()), ["2026-12-21T03:30:00.000Z", "2026-12-21T04:30:00.000Z", "2026-12-21T05:30:00.000Z"]);
});

test("spread does not queue drafts", () => {
  const results = plan([post("d1", { status: "DRAFT", jobId: null }), post("d2", { status: "DRAFT", jobId: null })], { type: "spread", start: "2026-12-21T09:00", spacingMinutes: 60 });
  assert.ok(results.every((r) => r.after.status === "DRAFT" && r.write?.enqueueJob === false));
});

test("schedule_drafts takes the next free slots and avoids taken ones", () => {
  const drafts = ["d1", "d2", "d3"].map((id, i) => post(id, { status: "DRAFT", scheduledAt: null, jobId: null, createdAt: new Date(2026, 11, 1, 0, i) }));
  const taken = new Set([new Date("2026-12-18T04:30:00Z").getTime()]); // 10:00 IST on the 18th
  const results = plan(drafts, { type: "schedule_drafts", slots: ["10:00", "18:00"], startDate: "2026-12-18" }, { ...context, occupied: new Map([["w1", taken]]) });
  assert.deepEqual(results.map((r) => r.after.scheduledAt), ["2026-12-18T12:30:00.000Z", "2026-12-19T04:30:00.000Z", "2026-12-19T12:30:00.000Z"]);
  assert.ok(results.every((r) => r.after.status === "SCHEDULED" && r.write?.enqueueJob));
});

test("schedule_drafts skips non-drafts and drafts without caption or accounts", () => {
  const results = plan(
    [post("s"), post("empty", { status: "DRAFT", scheduledAt: null, caption: "  ", jobId: null }), post("none", { status: "DRAFT", scheduledAt: null, targets: [], jobId: null })],
    { type: "schedule_drafts", window: { start: "2026-12-21T09:00", spacingMinutes: 30 } },
  );
  assert.deepEqual(results.map((r) => r.outcome), ["skip", "skip", "skip"]);
});

test("slots in the past are never used", () => {
  const [result] = plan([post("d", { status: "DRAFT", scheduledAt: null, jobId: null })], { type: "schedule_drafts", slots: ["09:00"], startDate: "2026-12-17" });
  assert.equal(result.after.scheduledAt, "2026-12-18T03:30:00.000Z");
});

test("edit caption: append, prepend, replace; platform variants follow", () => {
  const withOverride = post("p", { targets: [{ accountId: "a-x", platform: "X", captionOverride: "Short #a", status: "SCHEDULED" }] });
  const [appended] = plan([withOverride], { type: "edit", caption: { mode: "append", text: "Link in bio." } });
  assert.equal(appended.write?.caption, "Hello world\n\nLink in bio.");
  assert.equal(appended.write?.overrides["a-x"], "Short #a\n\nLink in bio.");
  const [replaced] = plan([post("p2")], { type: "edit", caption: { mode: "replace", text: "Brand new" } });
  assert.equal(replaced.write?.caption, "Brand new");
  const [prepended] = plan([post("p3")], { type: "edit", caption: { mode: "prepend", text: "NEW:" } });
  assert.equal(prepended.write?.caption, "NEW:\n\nHello world");
});

test("edit hashtags: add respects each network limit, remove cleans up", () => {
  const xPost = post("x", { caption: "Hi #a", targets: [{ accountId: "a-x", platform: "X", captionOverride: "Hi #a #b", status: "SCHEDULED" }] });
  const [added] = plan([xPost], { type: "edit", hashtags: { add: ["c", "d"] } });
  assert.equal(added.write?.overrides["a-x"], undefined, "X override already holds 2 tags, so it is left alone");
  assert.equal(added.write?.caption, "Hi #a\n\n#c", "base caption has room for one more tag");
  assert.ok(added.warnings.some((w) => w.includes("#d")));
  const [removed] = plan([xPost], { type: "edit", hashtags: { remove: ["a"] } });
  assert.equal(removed.write?.caption, "Hi");
  assert.equal(removed.write?.overrides["a-x"], "Hi #b");
});

test("edit targets: only this brand's publishable accounts", () => {
  const [ok] = plan([post("p")], { type: "edit", targets: { add: ["a-x"] } });
  assert.deepEqual(ok.write?.addTargets, ["a-x"]);
  assert.deepEqual(ok.after.targetAccountIds, ["a-ig", "a-x"]);
  const [other] = plan([post("p")], { type: "edit", targets: { add: ["a-other"] } });
  assert.equal(other.outcome, "skip");
  const [dead] = plan([post("p")], { type: "edit", targets: { add: ["a-dead"] } });
  assert.equal(dead.outcome, "skip");
  const [last] = plan([post("p")], { type: "edit", targets: { remove: ["a-ig"] } });
  assert.equal(last.outcome, "skip", "a scheduled post can't lose its only account");
  const [draftLast] = plan([post("d", { status: "DRAFT", jobId: null })], { type: "edit", targets: { remove: ["a-ig"] } });
  assert.equal(draftLast.outcome, "update");
});

test("edit status: SCHEDULED needs a future date, caption and account; DRAFT unschedules", () => {
  const [needsDate] = plan([post("d", { status: "DRAFT", scheduledAt: null, jobId: null })], { type: "edit", status: "SCHEDULED" });
  assert.equal(needsDate.outcome, "skip");
  const [queued] = plan([post("d", { status: "DRAFT", jobId: null })], { type: "edit", status: "SCHEDULED" });
  assert.equal(queued.after.status, "SCHEDULED");
  assert.equal(queued.write?.enqueueJob, true);
  const [back] = plan([post("s")], { type: "edit", status: "DRAFT" });
  assert.equal(back.write?.cancelJob, true);
  assert.equal(back.after.scheduledAt, null);
});

test("unknown ids are skipped without detail, results keep request order, summary adds up", () => {
  const parsed = bulkRequestSchema.parse({ postIds: ["p1", "ghost", "p2"], action: { type: "to_draft" } });
  const results = planBulk(parsed, [post("p1"), post("p2", { status: "PUBLISHED" })], context);
  assert.deepEqual(results.map((r) => r.postId), ["p1", "ghost", "p2"]);
  assert.deepEqual(summarizePlans(results), { total: 3, updated: 1, unchanged: 0, skipped: 2 });
  assert.match(results[1].reason ?? "", /not found/);
});
