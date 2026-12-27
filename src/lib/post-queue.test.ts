import assert from "node:assert/strict";
import { test } from "node:test";

import { canDismiss, deleteMode, dismissData, isInQueue, queueSection, queueWhere, reconnectBlock, sortQueue } from "./post-queue";

const NOW = Date.parse("2026-12-18T08:00:00Z");
const d = (s: string) => new Date(s);
const label = (p: string) => ({ INSTAGRAM: "Instagram", LINKEDIN: "LinkedIn" })[p] ?? p;

test("queue query excludes dismissed and published posts", () => {
  const where = queueWhere(["w1", "w2"]);
  assert.deepEqual(where, { workspaceId: { in: ["w1", "w2"] }, dismissedAt: null, status: { not: "PUBLISHED" } });
  assert.equal(isInQueue({ status: "SCHEDULED", scheduledAt: null, dismissedAt: null }), true);
  assert.equal(isInQueue({ status: "SCHEDULED", scheduledAt: null, dismissedAt: d("2026-12-17T00:00:00Z") }), false);
  assert.equal(isInQueue({ status: "PUBLISHED", scheduledAt: null, dismissedAt: null }), false);
});

test("queue ordering: upcoming soonest first, then undated drafts, then failed/past", () => {
  const posts = [
    { id: "failed-dec14", status: "FAILED", scheduledAt: d("2026-12-14T10:00:00Z") },
    { id: "partial-dec16", status: "PARTIAL", scheduledAt: d("2026-12-16T10:00:00Z") },
    { id: "undated", status: "DRAFT", scheduledAt: null },
    { id: "later", status: "SCHEDULED", scheduledAt: d("2026-12-25T10:00:00Z") },
    { id: "past-due", status: "SCHEDULED", scheduledAt: d("2026-12-17T10:00:00Z") },
    { id: "dated-draft", status: "DRAFT", scheduledAt: d("2026-12-19T10:00:00Z") },
    { id: "handed", status: "PUBLISHING", scheduledAt: d("2026-12-22T10:00:00Z") },
  ];
  assert.deepEqual(sortQueue(posts, NOW).map((p) => p.id), ["dated-draft", "handed", "later", "undated", "past-due", "partial-dec16", "failed-dec14"]);
  assert.equal(queueSection(posts[0], NOW), "past");
  assert.equal(queueSection(posts[2], NOW), "undated");
  assert.equal(queueSection(posts[3], NOW), "upcoming");
  assert.equal(queueSection(posts[4], NOW), "past");
});

test("dismiss is allowed for DRAFT, SCHEDULED, FAILED and PARTIAL, never for sent posts", () => {
  for (const status of ["DRAFT", "SCHEDULED", "FAILED", "PARTIAL"]) assert.equal(canDismiss(status), true, status);
  for (const status of ["PUBLISHED", "PUBLISHING"]) assert.equal(canDismiss(status), false, status);
});

test("dismissData persists dismissedAt (undated draft included) and only drops the job id", () => {
  const now = d("2026-12-18T08:00:00Z");
  const data = dismissData(now);
  assert.deepEqual(data, { dismissedAt: now, jobId: null, approvedAt: null });
  // No status, schedule or target fields: published history stays intact.
  assert.deepEqual(Object.keys(data).sort(), ["approvedAt", "dismissedAt", "jobId"]);
});

test("deletePost dismisses PARTIAL and Post for Me posts instead of deleting", () => {
  assert.equal(deleteMode({ status: "PARTIAL", postformePostId: null }), "dismiss");
  assert.equal(deleteMode({ status: "FAILED", postformePostId: "pfm_1" }), "dismiss");
  assert.equal(deleteMode({ status: "DRAFT", postformePostId: null }), "delete");
  assert.equal(deleteMode({ status: "FAILED", postformePostId: null }), "delete");
  assert.equal(deleteMode({ status: "PUBLISHED", postformePostId: "pfm_1" }), "blocked");
});

test("retry is blocked with a reconnect message when every open target is on a DISCONNECTED account", () => {
  const dead = { health: "DISCONNECTED", displayName: "Acme", platform: "LINKEDIN" };
  const ok = { health: "HEALTHY", displayName: "Acme IG", platform: "INSTAGRAM" };
  assert.equal(
    reconnectBlock([{ status: "FAILED", socialAccount: dead }, { status: "PUBLISHED", socialAccount: ok }], label),
    "Reconnect LinkedIn (Acme) in Accounts before retrying.",
  );
  assert.equal(reconnectBlock([{ status: "FAILED", socialAccount: dead }, { status: "FAILED", socialAccount: ok }], label), null);
  assert.equal(reconnectBlock([{ status: "PUBLISHED", socialAccount: ok }], label), null);
});
