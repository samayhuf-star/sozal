import "server-only";

import type { AssistantProvider, ChatFile, ChatTurn } from "@/lib/assistant/types";
import { askBackup, backupConfigured } from "@/lib/ai-backup";
import { toChatMessages } from "@/lib/ai-backup-core";
import { env } from "@/lib/env";
import { geminiGenerate, geminiPoolSize } from "@/lib/gemini-pool";
import { loadSettings } from "@/lib/settings";

export type ToolSpec = { name: string; description: string; parameters: Record<string, unknown> };
export type ToolCall = { id: string; name: string; args: Record<string, unknown> };
type Step = { text: string; calls: ToolCall[] };
type Json = Record<string, unknown>;

/** One provider conversation. `next` asks the model; `results` hands back what the tools returned. */
type Session = { via?: () => string | null; next: () => Promise<Step>; results: (items: { call: ToolCall; output: string }[]) => void };

const KEYS = { claude: "ANTHROPIC_API_KEY", chatgpt: "OPENAI_API_KEY", grok: "XAI_API_KEY" } as const;

/** Model names change often, so each can be overridden with an environment variable. */
const MODELS: Record<AssistantProvider, () => string> = {
  gemini: () => process.env.ASSISTANT_GEMINI_MODEL || "gemini-3.5-flash",
  claude: () => process.env.ASSISTANT_CLAUDE_MODEL || "claude-sonnet-5-6",
  chatgpt: () => process.env.ASSISTANT_OPENAI_MODEL || "gpt-6.1-sol",
  grok: () => process.env.ASSISTANT_XAI_MODEL || "grok-4.5",
};

export class AssistantError extends Error {}

export async function availableProviders(): Promise<AssistantProvider[]> {
  await loadSettings();
  // Gemini first; Groq and OpenRouter answer in its place when it can't.
  if ((await geminiPoolSize()) > 0 || (await backupConfigured())) return ["gemini"];
  return [];
}

function parseArgs(raw: unknown): Json {
  if (raw && typeof raw === "object") return raw as Json;
  try {
    return JSON.parse(String(raw || "{}")) as Json;
  } catch {
    return {};
  }
}

async function post(label: string, url: string, headers: Record<string, string>, body: Json): Promise<Json> {
  let response: Response;
  try {
    response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) });
  } catch {
    throw new AssistantError(`${label} did not answer. Try again.`);
  }
  const json = (await response.json().catch(() => ({}))) as Json;
  if (response.ok) return json;
  const detail = String((json.error as Json | undefined)?.message ?? json.error ?? "").slice(0, 200);
  console.error("[sozal] assistant provider error", label, response.status, detail);
  if (response.status === 401 || response.status === 403) throw new AssistantError(`${label} rejected the API key. Check it in Admin > Integrations.`);
  if (response.status === 429) throw new AssistantError(`${label} is rate limited or out of credit.`);
  throw new AssistantError(`${label} answered ${response.status}${detail ? `: ${detail}` : ""}`);
}

const isText = (file: ChatFile) => file.mimeType.startsWith("text/") || file.mimeType === "application/json";
const asText = (file: ChatFile) => `Attached file "${file.name}":\n${Buffer.from(file.data, "base64").toString("utf8").slice(0, 60_000)}`;

/** How long a model may take for one step before the next one is tried. */
const FAST_MS = 12_000;
const slowUntil = new Map<string, number>();

function gemini(system: string, turns: ChatTurn[], files: ChatFile[], tools: ToolSpec[]): Session {
  const contents: { role: string; parts: Json[] }[] = turns.map((turn) => ({ role: turn.role === "user" ? "user" : "model", parts: [{ text: turn.text }] }));
  contents[contents.length - 1].parts.push(...files.map((file) => (isText(file) ? { text: asText(file) } : { inlineData: { mimeType: file.mimeType, data: file.data } })));
  let via: string | null = null;

  /** Groq, then OpenRouter, with the whole conversation so far. Keeps the first error when they can't help either. */
  async function backup(cause: unknown): Promise<Step> {
    const messages = toChatMessages(system, contents);
    if (!messages) throw cause;
    try {
      const reply = await askBackup({ messages, tools });
      via = reply.via;
      contents.push({ role: "model", parts: [...(reply.text || !reply.calls.length ? [{ text: reply.text }] : []), ...reply.calls.map((call) => ({ functionCall: { name: call.name, args: call.args } }))] });
      return { text: reply.text, calls: reply.calls.map((call, i) => ({ ...call, id: `call-${i}` })) };
    } catch (error) {
      console.error("[sozal] assistant backups failed", error instanceof Error ? error.message : error);
      throw cause ?? new AssistantError("The backup AI stopped answering. Try again in a minute.");
    }
  }

  return {
    via: () => via,
    async next() {
      // Gemini refuses tool calls it did not sign itself, so once a backup has taken over it finishes the job.
      if (via) return backup(null);
      const hasBackup = await backupConfigured();
      const request = { systemInstruction: { parts: [{ text: system }] }, contents, tools: [{ functionDeclarations: tools }] };
      // A chat can't wait a minute per step: a model that is slow or overloaded is dropped for the next one,
      // and left out for a few minutes. The last one is the slow fallback and gets the full time.
      const order = [...new Set([MODELS.gemini(), "gemini-3.5-flash-lite", "gemini-3.6-flash"])];
      const ready = order.filter((model) => (slowUntil.get(model) ?? 0) < Date.now());
      const models = ready.length ? ready : order;
      let parts: Json[] | null = null;
      let lastError: unknown;
      for (const model of models) {
        try {
          parts = (await geminiGenerate(model, request, model === models[models.length - 1] && !hasBackup ? 120_000 : FAST_MS)) as Json[];
          break;
        } catch (error) {
          lastError = error;
          const message = error instanceof Error ? error.message : "";
          // Try the next Gemini model when this one is overloaded, retired, or out of quota.
          if (!/503|404|no longer available|exhausted|quota|rate-limited|high demand|timeout|aborted/i.test(message)) break;
          if (/503|high demand|timeout|aborted/i.test(message)) slowUntil.set(model, Date.now() + 3 * 60_000);
        }
      }
      if (!parts) {
        const cause = lastError instanceof Error ? lastError : new AssistantError("Gemini could not answer. Try again.");
        if (hasBackup) return backup(cause);
        throw cause;
      }
      // Sent back untouched: Gemini needs its own thought signatures on later turns.
      contents.push({ role: "model", parts: parts.length ? parts : [{ text: "" }] });
      return {
        text: parts.filter((part) => !part.thought).map((part) => String(part.text ?? "")).join("").trim(),
        calls: parts.flatMap((part, i) => {
          const call = part.functionCall as { id?: string; name: string; args?: Json } | undefined;
          return call ? [{ id: call.id ?? `call-${i}`, name: call.name, args: call.args ?? {} }] : [];
        }),
      };
    },
    results(items) {
      contents.push({ role: "user", parts: items.map(({ call, output }) => ({ functionResponse: { ...(call.id.startsWith("call-") ? {} : { id: call.id }), name: call.name, response: { output } } })) });
    },
  };
}

function claude(system: string, turns: ChatTurn[], files: ChatFile[], tools: ToolSpec[]): Session {
  const messages: { role: string; content: unknown }[] = turns.map((turn) => ({ role: turn.role, content: turn.text }));
  const last = messages[messages.length - 1];
  last.content = [
    ...files.map((file) => (isText(file) ? { type: "text", text: asText(file) } : { type: file.mimeType === "application/pdf" ? "document" : "image", source: { type: "base64", media_type: file.mimeType, data: file.data } })),
    { type: "text", text: last.content },
  ];
  return {
    async next() {
      const json = await post("Claude", "https://api.anthropic.com/v1/messages", { "x-api-key": env(KEYS.claude)!, "anthropic-version": "2023-06-01" }, {
        model: MODELS.claude(),
        max_tokens: 4096,
        system,
        messages,
        tools: tools.map((tool) => ({ name: tool.name, description: tool.description, input_schema: tool.parameters })),
      });
      const content = (json.content ?? []) as Json[];
      messages.push({ role: "assistant", content });
      return {
        text: content.filter((block) => block.type === "text").map((block) => String(block.text)).join("\n").trim(),
        calls: content.filter((block) => block.type === "tool_use").map((block) => ({ id: String(block.id), name: String(block.name), args: parseArgs(block.input) })),
      };
    },
    results(items) {
      messages.push({ role: "user", content: items.map(({ call, output }) => ({ type: "tool_result", tool_use_id: call.id, content: output })) });
    },
  };
}

/** ChatGPT and Grok both speak the Responses API. */
function responses(provider: "chatgpt" | "grok", system: string, turns: ChatTurn[], files: ChatFile[], tools: ToolSpec[]): Session {
  const label = provider === "grok" ? "Grok" : "ChatGPT";
  const url = provider === "grok" ? "https://api.x.ai/v1/responses" : "https://api.openai.com/v1/responses";
  const input: Json[] = turns.map((turn) => ({ role: turn.role, content: turn.text }));
  const last = input[input.length - 1];
  last.content = [
    { type: "input_text", text: last.content },
    ...files.map((file) => {
      if (isText(file)) return { type: "input_text", text: asText(file) };
      const data = `data:${file.mimeType};base64,${file.data}`;
      return file.mimeType === "application/pdf" ? { type: "input_file", filename: file.name, file_data: data } : { type: "input_image", image_url: data };
    }),
  ];
  return {
    async next() {
      const json = await post(label, url, { Authorization: `Bearer ${env(KEYS[provider])}` }, {
        model: MODELS[provider](),
        instructions: system,
        input,
        tools: tools.map((tool) => ({ type: "function", name: tool.name, description: tool.description, parameters: tool.parameters })),
      });
      const output = (json.output ?? []) as Json[];
      input.push(...output);
      return {
        text: output.filter((item) => item.type === "message").flatMap((item) => (item.content as Json[]) ?? []).map((part) => String(part.text ?? "")).join("\n").trim(),
        calls: output.filter((item) => item.type === "function_call").map((item) => ({ id: String(item.call_id), name: String(item.name), args: parseArgs(item.arguments) })),
      };
    },
    results(items) {
      input.push(...items.map(({ call, output }) => ({ type: "function_call_output", call_id: call.id, output })));
    },
  };
}

export function startSession(provider: AssistantProvider, system: string, turns: ChatTurn[], files: ChatFile[], tools: ToolSpec[]): Session {
  if (provider === "gemini") return gemini(system, turns, files, tools);
  if (provider === "claude") return claude(system, turns, files, tools);
  return responses(provider, system, turns, files, tools);
}
