import assert from "node:assert/strict";
import test from "node:test";

import { stubModules } from "./testing/harness";
import { publisherHarness } from "./testing/publisher";

const t = publisherHarness();
stubModules({
  "@/lib/api-auth": {
    corsPreflight: () => new Response(),
    jsonOk: (data: unknown) => Response.json(data),
    jsonError: (error: string, status: number) => Response.json({ error }, { status }),
    requireApiAuth: async () => ({ principal: {} }),
    workspaceFilter: () => ({ ids: null }),
    workspaceWhere: () => ({}),
  },
});
t.brand("w1");

/** The four kinds of refusal seen in production, December 2026 (details shortened). */
const REAL: [string, "login" | "locked"][] = [
  ["Account needs to be reconnected: The session has been invalidated because the user changed their password.", "login"],
  ["Failed to post to Twitter: Request failed with code 401 - Unauthorized", "login"],
  ['Failed to post to LinkedIn: Failed to register LinkedIn media upload: 401 {"status":401,"code":"AUTHENTICATION_FAILED"}', "login"],
  ["Failed to post to Twitter: Request failed with code 403 - Forbidden: Your account is temporarily locked. Please log in to unlock it.", "locked"],
];

async function refuse(id: string, error: string) {
  const { applyResults } = await import("./publishing");
  t.account(id, "w1", { platform: "X" });
  t.duePost(`p-${id}`, "w1", [id], { status: "PUBLISHING", postformePostId: `sp-${id}` });
  t.target(`p-${id}`, id).status = "PUBLISHING";
  const results = [{ accountId: `spc_${id}`, status: "failed" as const, error }];
  await applyResults(`p-${id}`, `sp-${id}`, results);
  return results;
}

test("the refusals seen in production flag the account, and the API says which kind it is", async () => {
  for (const [index, [error]] of REAL.entries()) await refuse(`a${index}`, error);
  const { GET } = await import("../app/api/v1/accounts/route");
  const { accounts } = (await (await GET(new Request("http://test.local/api/v1/accounts"), {})).json()) as { accounts: { id: string; problem: string | null; loginFailedAt: string | null }[] };
  assert.deepEqual(accounts.map((account) => account.problem), REAL.map(([, kind]) => kind));
  assert.ok(accounts.every((account) => account.loginFailedAt));
});

test("a refusal that is about the post, or about Sozal's own key, does not flag the account", async () => {
  const { accountProblem } = await import("./account-health");
  for (const reason of [
    "Failed to post to Twitter: Request failed with code 403 - Forbidden: duplicate content",
    "Post for Me 401: Unauthorized",
    "The caption is 401 characters long.",
    "This video is blocked in your account's region.",
    "Failed to process video",
    null,
  ]) assert.equal(accountProblem(reason), null, String(reason));
  assert.equal(accountProblem("Error validating access token: invalid or expired token"), "login");
  assert.equal(accountProblem("The access token has expired"), "login");
});

test("reading an old refusal again does not flag an account that was reconnected since", async () => {
  const { applyResults } = await import("./publishing");
  const results = await refuse("again", REAL[1][0]);
  assert.ok(t.db.get("socialAccount", "again").loginFailedAt);
  Object.assign(t.db.get("socialAccount", "again"), { loginFailedAt: null, loginFailedReason: null });
  await applyResults("p-again", "sp-again", results);
  assert.equal(t.db.get("socialAccount", "again").loginFailedAt, null);
});
