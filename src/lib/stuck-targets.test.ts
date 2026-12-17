import assert from "node:assert/strict";
import { test } from "node:test";

import { judgeStuckTarget, STUCK_GRACE_MS } from "./stuck-targets";

const target = { id: "t1", accountId: "spc_yt" };
const day = 24 * 60 * 60_000;

test("a success result marks the target for PUBLISHED", () => {
  const verdict = judgeStuckTarget(target, [{ accountId: "spc_yt", status: "success", platformUrl: "https://youtu.be/x" }], { dueForMs: STUCK_GRACE_MS, hasRemoteId: true, postStatus: "PUBLISHED" });
  assert.equal(verdict.kind, "result");
});

test("a failed result keeps Post for Me's error text", () => {
  const verdict = judgeStuckTarget(target, [{ accountId: "spc_yt", status: "failed", error: "Failed to process video" }], { dueForMs: 2 * day, hasRemoteId: true, postStatus: "PARTIAL" });
  assert.equal(verdict.kind, "result");
  assert.equal(verdict.kind === "result" && verdict.result.error, "Failed to process video");
});

test("a pending result waits, then fails after 24h", () => {
  const pending = [{ accountId: "spc_yt", status: "pending" as const }];
  assert.equal(judgeStuckTarget(target, pending, { dueForMs: day / 2, hasRemoteId: true, postStatus: "PUBLISHING" }).kind, "wait");
  assert.equal(judgeStuckTarget(target, pending, { dueForMs: 2 * day, hasRemoteId: true, postStatus: "PUBLISHING" }).kind, "fail");
});

test("account missing from results fails; unreachable Post for Me waits", () => {
  const other = [{ accountId: "spc_other", status: "success" as const }];
  assert.equal(judgeStuckTarget(target, other, { dueForMs: STUCK_GRACE_MS, hasRemoteId: true, postStatus: "PUBLISHED" }).kind, "fail");
  assert.equal(judgeStuckTarget(target, null, { dueForMs: 3 * day, hasRemoteId: true, postStatus: "PUBLISHED" }).kind, "wait");
});

test("never-sent targets: finalised posts fail, scheduled posts are left to the due sweep", () => {
  assert.equal(judgeStuckTarget(target, null, { dueForMs: day, hasRemoteId: false, postStatus: "PUBLISHED" }).kind, "fail");
  assert.equal(judgeStuckTarget(target, null, { dueForMs: day, hasRemoteId: false, postStatus: "SCHEDULED" }).kind, "wait");
});
