import assert from "node:assert/strict";
import test from "node:test";

import { stubModules } from "./testing/harness";
import { publisherHarness } from "./testing/publisher";

/**
 * The double-post protection with the real Post for Me client and a scripted network. A post that was tried before may
 * only be sent again when Post for Me clearly answers that the earlier try did not go out.
 */
const t = publisherHarness();
stubModules({
  "@/lib/settings": { loadSettings: async () => undefined },
  "@/lib/env": { env: (key: string) => (key === "POSTFORME_API_KEY" ? "test-key" : undefined), appUrl: () => "http://test.local" },
});

const HOUR = 60 * 60_000;
const created_at = new Date(Date.now() - HOUR).toISOString();
const own = { id: "sp_1", external_id: "p1", status: "processed", created_at, social_accounts: [{ id: "spc_fb" }] };
const json = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status });

/** Presses Retry on a post tried an hour ago. Returns how many times it was sent. */
async function retryWith(answers: { posts: () => Response; results?: () => Response }) {
  t.db.tables = {};
  t.brand("w1");
  t.account("fb", "w1");
  t.duePost("p1", "w1", ["fb"], { status: "FAILED", sendAttemptedAt: new Date(Date.now() - HOUR) });
  t.target("p1", "fb").status = "FAILED";
  const { liveAdapter } = await import("./postforme/live");
  Object.assign(t.adapter, liveAdapter);
  let sends = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.host, "api.postforme.dev");
    if (init?.method === "POST") {
      sends += 1;
      return json({ id: "sp_new" })();
    }
    if (url.pathname === "/v1/social-posts") {
      assert.equal(url.searchParams.get("external_id"), "p1");
      return answers.posts();
    }
    return (answers.results ?? json({ data: [] }))();
  }) as typeof fetch;
  try {
    await (await import("./post-retry")).retryFailedPostById("p1");
  } finally {
    globalThis.fetch = realFetch;
  }
  return sends;
}

const UNKNOWN: [string, Parameters<typeof retryWith>[0]][] = [
  ["the filter is ignored and other posts come back", { posts: json({ data: [{ ...own, id: "sp_9", external_id: "someone-else" }] }) }],
  ["other posts come back next to this one", { posts: json({ data: [own, { ...own, id: "sp_9", external_id: "someone-else" }] }) }],
  ["external_id is left out", { posts: json({ data: [{ ...own, external_id: undefined }] }) }],
  ["external_id is null", { posts: json({ data: [{ ...own, external_id: null }] }) }],
  ["the lookup answers 500", { posts: json({ message: "oops" }, 500) }],
  ["the lookup answers 404", { posts: json({ message: "no" }, 404) }],
  ["the lookup answers 401", { posts: json({ message: "no" }, 401) }],
  ["the lookup answers something that is not a list", { posts: json({ message: "ok" }) }],
  ["the connection drops", { posts: () => { throw new TypeError("fetch failed"); } }],
  ["the results answer 500", { posts: json({ data: [own] }), results: json({ message: "oops" }, 500) }],
  ["the results are not a list", { posts: json({ data: [own] }), results: json({ message: "ok" }) }],
  ["the results belong to another post", { posts: json({ data: [own] }), results: json({ data: [{ id: "r", post_id: "sp_9", social_account_id: "spc_fb", success: false, error: "x" }] }) }],
];

for (const [name, answers] of UNKNOWN) {
  test(`nothing is sent again when ${name}`, async () => {
    assert.equal(await retryWith(answers), 0);
    assert.equal(t.db.get("post", "p1").status, "FAILED");
    assert.match(String(t.db.get("post", "p1").failureReason), /did not send this again/);
  });
}

const HELD: [string, Parameters<typeof retryWith>[0]][] = [
  ["the list is empty", { posts: json({ data: [] }) }],
  ["the finished post has no results", { posts: json({ data: [own] }) }],
  ["the finished post only has a result for another account", { posts: json({ data: [own] }), results: json({ data: [{ id: "r", post_id: "sp_1", social_account_id: "spc_x", success: false, error: "x" }] }) }],
];

for (const [name, answers] of HELD) {
  test(`nothing is sent again when ${name}`, async () => {
    assert.equal(await retryWith(answers), 0);
    assert.equal(t.db.get("post", "p1").status, "FAILED");
    assert.match(String(t.db.get("post", "p1").failureReason), /could not confirm whether this was already posted.*Check the network first/);
  });
}

test("a clear answer still lets the post go out again", async () => {
  const refused = { id: "r", post_id: "sp_1", social_account_id: "spc_fb", success: false, error: "Video too long" };
  assert.equal(await retryWith({ posts: json({ data: [own] }), results: json({ data: [refused] }) }), 1);
});
