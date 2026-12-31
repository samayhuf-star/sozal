import assert from "node:assert/strict";
import test from "node:test";

import { publisherHarness } from "./testing/publisher";

const t = publisherHarness();
t.brand("w1");
const old = { health: "DISCONNECTED", disconnectedAt: new Date() };

const page = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, workspaceId: "w1", platform: "FACEBOOK", username: name, displayName: name, health: "HEALTHY", disconnectedAt: null as Date | null, postformeAccountId: `spc_${id}`, ...extra,
});

test("a disconnected page is never swapped for a page with another name, even when it is the only live one", async () => {
  const { chooseReplacement } = await import("./account-replacement");
  assert.equal(chooseReplacement(page("a", "Klenzer Apps", old), [page("b", "Krosz Visa")]), null);
});

test("the same page connected again is still found, by name or handle", async () => {
  const { chooseReplacement } = await import("./account-replacement");
  assert.equal(chooseReplacement(page("a", "Klenzer Apps", old), [page("b", "Krosz Visa"), page("c", "klenzer apps")])?.id, "c");
  assert.equal(chooseReplacement(page("a", "@klenzer", old), [page("d", "Klenzer Official", { username: "klenzer" })])?.id, "d");
});

test("publishing a post aimed at a disconnected page does not send it to the brand's other page", async () => {
  const { publishPost } = await import("./publishing");
  t.account("klenzer", "w1", old);
  t.account("visa", "w1");
  t.duePost("p1", "w1", ["klenzer"]);
  await publishPost("p1");
  assert.equal(t.sent.length, 0);
  assert.equal(t.db.get("post", "p1").status, "FAILED");
  assert.equal(t.target("p1", "klenzer").socialAccountId, "klenzer");
});
