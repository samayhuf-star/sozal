import assert from "node:assert/strict";
import { test } from "node:test";

import { selectAutoTargets, type AutoTargetCandidate } from "./auto-target-rules";

const acct = (over: Partial<AutoTargetCandidate>): AutoTargetCandidate => ({
  id: "a", platform: "INSTAGRAM", username: "u", health: "HEALTHY", disconnectedAt: null, postformeAccountId: "spc_1", ...over,
});

test("healthy and expiring accounts are included, broken ones are not", () => {
  const picked = selectAutoTargets(
    [
      acct({ id: "ig", platform: "INSTAGRAM", health: "EXPIRING" }),
      acct({ id: "fb", platform: "FACEBOOK" }),
      acct({ id: "x", platform: "X", health: "RECONNECT" }),
      acct({ id: "li", platform: "LINKEDIN", health: "ERROR" }),
      acct({ id: "pin", platform: "PINTEREST", disconnectedAt: new Date() }),
      acct({ id: "th", platform: "THREADS", postformeAccountId: null }),
    ],
    ["IMAGE"],
  );
  assert.deepEqual(picked.map((a) => a.id), ["fb", "ig"]);
});

test("YouTube only takes video; Quora never", () => {
  const list = [acct({ id: "yt", platform: "YOUTUBE" }), acct({ id: "q", platform: "QUORA" }), acct({ id: "ig" })];
  assert.deepEqual(selectAutoTargets(list, ["VIDEO"]).map((a) => a.id), ["ig", "yt"]);
  assert.deepEqual(selectAutoTargets(list, ["IMAGE"]).map((a) => a.id), ["ig"]);
});
