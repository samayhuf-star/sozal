import assert from "node:assert/strict";
import { test } from "node:test";

import { backupTargets, runBackup, stripThinking, toChatMessages } from "@/lib/ai-backup-core";

const all = backupTargets({ groq: "g", openrouter: "o" });
const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
const said = (content: string, tool_calls?: unknown) => ({ choices: [{ message: { content, tool_calls } }] });
function fake(answers: Response[]) {
  const asked: string[] = [];
  const fetcher = (async (_url: string, init: RequestInit) => {
    asked.push(JSON.parse(String(init.body)).model);
    return answers.shift()!;
  }) as unknown as typeof fetch;
  return { asked, fetcher };
}
const hello = { messages: [{ role: "user", content: "hi" }] };

test("Groq answers before OpenRouter, and a missing key is left out", async () => {
  assert.deepEqual(all.map((item) => item.via), ["Groq", "Groq", "OpenRouter"]);
  assert.deepEqual(backupTargets({ openrouter: "o" }).map((item) => item.via), ["OpenRouter"]);
  const { asked, fetcher } = fake([reply(200, said("ok"))]);
  assert.equal((await runBackup(hello, all, new Map(), fetcher)).via, "Groq");
  assert.deepEqual(asked, ["qwen/qwen3.8-27b"]);
});

test("a limit moves on to the next one and is remembered", async () => {
  const resting = new Map<string, number>();
  const first = fake([reply(429, { error: { message: "limit" } }, { "retry-after": "600" }), reply(429, {}), reply(200, said("from openrouter"))]);
  assert.equal((await runBackup(hello, all, resting, first.fetcher)).via, "OpenRouter");
  const second = fake([reply(200, said("again"))]);
  await runBackup(hello, all, resting, second.fetcher);
  assert.deepEqual(second.asked, ["openrouter/free"]);
});

test("broken tool input and unusable text are never returned", async () => {
  const bad = [{ id: "a", function: { name: "delete_posts", arguments: '{"ids":["1"' } }];
  const { fetcher } = fake([reply(200, said("", bad)), reply(200, said("not json")), reply(200, said('{"a":1}'))]);
  const result = await runBackup({ ...hello, usable: (text) => text.startsWith("{") }, all, new Map(), fetcher);
  assert.equal(result.text, '{"a":1}');
  assert.deepEqual(result.calls, []);
});

test("when every backup fails the reasons are listed", async () => {
  const { fetcher } = fake([reply(500, {}), reply(401, {}), reply(503, {})]);
  await assert.rejects(runBackup(hello, all, new Map(), fetcher), /Groq.*500.*401.*OpenRouter.*503/);
});

test("a Gemini conversation keeps its tool calls and results paired", () => {
  const messages = toChatMessages("sys", [
    { role: "user", parts: [{ text: "how many?" }] },
    { role: "model", parts: [{ text: "secret", thought: true }, { functionCall: { name: "a", args: { x: 1 } }, thoughtSignature: "s" }, { functionCall: { name: "b" } }] },
    { role: "user", parts: [{ functionResponse: { name: "a", response: { output: "1" } } }, { functionResponse: { name: "b", response: { output: "2" } } }] },
  ])!;
  assert.deepEqual(messages.map((message) => message.role), ["system", "user", "assistant", "tool", "tool"]);
  assert.deepEqual((messages[2].tool_calls as { id: string }[]).map((call) => call.id), [messages[3].tool_call_id, messages[4].tool_call_id]);
  assert.ok(!JSON.stringify(messages).includes("secret"));
});

test("pictures skip models that can't see, and PDFs are refused", async () => {
  const messages = toChatMessages(null, [{ role: "user", parts: [{ text: "look" }, { inlineData: { mimeType: "image/png", data: "AA" } }] }])!;
  const { asked, fetcher } = fake([reply(500, {}), reply(200, said("a cat"))]);
  await runBackup({ messages }, all, new Map(), fetcher);
  assert.deepEqual(asked, ["qwen/qwen3.8-27b", "openrouter/free"]);
  assert.equal(toChatMessages(null, [{ role: "user", parts: [{ inlineData: { mimeType: "application/pdf", data: "AA" } }] }]), null);
});

test("thinking is removed from answers", () => assert.equal(stripThinking("<think>hmm</think>\nHi"), "Hi"));
