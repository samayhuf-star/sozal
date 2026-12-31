import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { parseRules, type PostFacts } from "@/lib/posting-limits/core";
import rulesFile from "@/lib/posting-limits/rules.json";
import type { CreateRemotePostInput } from "@/lib/postforme/types";

const rules = parseRules(rulesFile)!;
const noon = new Date("2026-03-10T06:30:00Z");

const input = (over: Partial<CreateRemotePostInput> = {}): CreateRemotePostInput => ({ postId: "p1", caption: "Hi", accountIds: ["spc_1"], mediaUrls: [], captionOverrides: [], ...over });
const facts = (over: Partial<PostFacts> = {}): PostFacts => ({ approvedAt: new Date(), caption: "Hi", brandName: "Klenzer", brandSlug: "klenzer", accounts: [{ id: "spc_1", displayName: "K", username: "k" }], ...over });

import { guardedCreatePost, PostingBlockedError } from "@/lib/posting-limits/guard-core";

function deps(over: Record<string, unknown> = {}, history: Map<string, Date[]> | null = new Map([["spc_1", []]])) {
  return { now: () => noon, loadRules: () => rules, loadPost: async () => facts(), loadHistory: async () => history, ...over } as never;
}

test("a refused send never calls Post for Me", async () => {
    let calls = 0;
  const send = async () => { calls++; return { id: "r1", results: [] }; };
  const cases: [string, Record<string, unknown>, Map<string, Date[]> | null][] = [
    ["unapproved", { loadPost: async () => facts({ approvedAt: null }) }, new Map()],
    ["rules unreadable", { loadRules: () => null }, new Map()],
    ["history unreadable", {}, null],
    ["post missing", { loadPost: async () => null }, new Map()],
    ["cryptogold", { loadPost: async () => facts({ brandName: "CryptoGold" }) }, new Map()],
    ["after hours", { now: () => new Date("2026-03-10T20:00:00Z") }, new Map([["spc_1", []]])],
    ["loader throws", { loadPost: async () => { throw new Error("db down"); } }, new Map()],
  ];
  for (const [name, over, history] of cases) {
    await assert.rejects(() => guardedCreatePost(input(), send, deps(over, history), async () => {}), (e: unknown) => e instanceof PostingBlockedError, name);
  }
  assert.equal(calls, 0);
});

test("an account Sozal does not know cannot be added to a send", async () => {
    let calls = 0;
  await assert.rejects(() => guardedCreatePost(input({ accountIds: ["spc_1", "spc_x"] }), async () => { calls++; return { id: "r", results: [] }; }, deps(), async () => {}));
  assert.equal(calls, 0);
});

test("caption overrides are scanned for CryptoGold", async () => {
    await assert.rejects(() => guardedCreatePost(input({ captionOverrides: [{ accountId: "spc_1", caption: "crypto gold" }] }), async () => ({ id: "r", results: [] }), deps(), async () => {}));
});

test("an allowed send goes once and is recorded before the next check", async () => {
    const sent: Date[] = [];
  const d = deps({ loadHistory: async () => new Map([["spc_1", [...sent]]]) });
  const send = async () => ({ id: "r1", results: [] });
  const record = async () => { sent.push(noon); };
  const noRecord = async () => {};
  void noRecord;
  const results = await Promise.allSettled([
    guardedCreatePost(input({ postId: "a" }), send, d, record),
    guardedCreatePost(input({ postId: "b" }), send, d, record),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.filter((r) => r.status === "rejected").length, 1);
});

function walk(dir: string, out: string[] = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) out.push(full);
  }
  return out;
}

test("no code outside the adapters calls createPost or the Post for Me posts endpoint", () => {
  const allowed = new Set(["src/lib/postforme/live.ts", "src/lib/postforme/mock.ts", "src/lib/postforme/types.ts", "src/lib/posting-limits/guard.ts", "src/lib/posting-limits/guard-core.ts"]);
  const offenders: string[] = [];
  for (const file of walk("src")) {
    if (allowed.has(file)) continue;
    const text = readFileSync(file, "utf8");
    if (/\.createPost\(/.test(text) || /\/v1\/social-posts["'`]/.test(text)) offenders.push(file);
  }
  // The only caller is publishPost, which gets its adapter from postForMe().
  assert.deepEqual(offenders, ["src/lib/publishing.ts"]);
  const publishing = readFileSync("src/lib/publishing.ts", "utf8");
  assert.ok(publishing.includes('import { postForMe } from "@/lib/postforme"'));
  assert.ok(!/liveAdapter|mockAdapter/.test(publishing));
});

test("postForMe() only hands out guarded adapters", () => {
  const index = readFileSync("src/lib/postforme/index.ts", "utf8");
  assert.ok(index.includes("withPostingLimits(liveAdapter)") && index.includes("withPostingLimits(mockAdapter)"));
  assert.ok(!/return env\("POSTFORME_API_KEY"\) \? liveAdapter : mockAdapter/.test(index));
});

test("every sending entry point reaches publishPost", () => {
  const callers = walk("src").filter((f) => /\bpublishPost\(/.test(readFileSync(f, "utf8"))).sort();
  for (const expected of ["src/actions/posts.ts", "src/lib/api-posts.ts", "src/lib/jobs/handlers.ts", "src/lib/jobs/worker.ts", "src/lib/post-retry.ts", "src/lib/publishing.ts"]) {
    assert.ok(callers.includes(expected), expected);
  }
});
