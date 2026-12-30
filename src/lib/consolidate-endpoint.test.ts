import assert from "node:assert/strict";
import test from "node:test";

import { FakeDb, stubModules } from "./testing/harness";

const db = new FakeDb();
stubModules({ "@/lib/db": { prisma: db.client() }, "@/lib/provision": { tokenOk: async () => true } });

test("the brand consolidation endpoint refuses, and every brand stays", async () => {
  // The brand it used to merge everything into, and one that is not on its fixed list.
  db.add("workspace", { id: "cmx09losj0001qk3r3vnqcm8w", name: "Shared" });
  db.add("workspace", { id: "other", name: "Other" });
  db.add("socialAccount", { id: "a", workspaceId: "other" });
  const { POST } = await import("../app/api/internal/consolidate-app-brands/route");
  const request = () => new Request("http://test.local/api", { method: "POST", headers: { authorization: "Bearer t" }, body: JSON.stringify({ confirm: "klenzer-apps" }) });
  const response = await POST(request(), {}).catch((error) => ({ status: `threw: ${error}` }));
  assert.equal(response.status, 410);
  assert.deepEqual(db.rows("workspace").map((row) => row.id), ["cmx09losj0001qk3r3vnqcm8w", "other"]);
  assert.equal(db.get("socialAccount", "a").workspaceId, "other");
});
