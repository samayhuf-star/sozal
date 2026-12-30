import assert from "node:assert/strict";
import test from "node:test";

import { FakeDb, stubModules } from "../testing/harness";

const db = new FakeDb();
stubModules({ "@/lib/db": { prisma: db.client() } });

test("the daily summary lists accounts with a refused login and leaves out the ones you removed", async () => {
  db.add("workspace", { id: "w1", name: "Brand" });
  const account = (username: string, data: object) => db.add("socialAccount", { workspaceId: "w1", platform: "X", username, displayName: username, ...data });
  const gone = { health: "DISCONNECTED", disconnectedAt: new Date() };
  account("fine", {});
  account("refused", { loginFailedAt: new Date(), loginFailedReason: "Request failed with code 401 - Unauthorized" });
  account("locked", { loginFailedAt: new Date(), loginFailedReason: "To protect our users, this account is temporarily locked." });
  account("dropped", { ...gone, healthDetail: null });
  account("removed", { ...gone, healthDetail: "Removed by you", loginFailedAt: new Date() });

  const { loadSummaryData } = await import("./data");
  const { attention } = await loadSummaryData(new Date());
  const about = (name: string) => attention.filter((item) => item.text.includes(` ${name} `)).map((item) => item.text);
  assert.match(about("refused").join(), /needs to be reconnected/);
  assert.match(about("locked").join(), /locked by the network/);
  assert.match(about("dropped").join(), /is disconnected/);
  assert.deepEqual([about("removed"), about("fine")], [[], []]);
  assert.equal(attention.length, 3);
});
