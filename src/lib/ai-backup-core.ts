/** Backups for when Gemini can't answer: Groq first, then OpenRouter's free models. No database and no server-only import, so it is unit tested. */

type Json = Record<string, unknown>;
export type BackupTool = { name: string; description: string; parameters: Json };
export type BackupCall = { id: string; name: string; args: Json };
export type BackupReply = { text: string; calls: BackupCall[]; via: string };
export type BackupRequest = {
  messages: Json[];
  tools?: BackupTool[];
  /** Return false for a reply that can't be used, so the next model gets a turn. */
  usable?: (text: string) => boolean;
};
export type BackupKeys = { groq?: string; openrouter?: string };
type GeminiContent = { role: string; parts: Json[] };

type Target = { via: string; url: string; key: string; model: string; sees: boolean };

export function backupTargets(keys: BackupKeys, models: { groq?: string; openrouter?: string } = {}): Target[] {
  const groq = "https://api.groq.com/openai/v1/chat/completions";
  return [
    ...(keys.groq
      ? [
          { via: "Groq", url: groq, key: keys.groq, model: models.groq || "qwen/qwen3.8-27b", sees: true },
          // Its own daily allowance, so a second model doubles what Groq gives. It can't see pictures.
          { via: "Groq", url: groq, key: keys.groq, model: "openai/gpt-oss-120b", sees: false },
        ]
      : []),
    ...(keys.openrouter ? [{ via: "OpenRouter", url: "https://openrouter.ai/api/v1/chat/completions", key: keys.openrouter, model: models.openrouter || "openrouter/free", sees: true }] : []),
  ];
}

/** A Gemini conversation as chat messages. Null when it holds something the backups can't read (PDF, audio, video). */
export function toChatMessages(system: string | null, contents: GeminiContent[]): Json[] | null {
  const out: Json[] = system ? [{ role: "system", content: system }] : [];
  // Gemini may leave ids out; a result answers the calls of the turn before it, in order.
  let open: string[] = [];
  for (const [turn, content] of contents.entries()) {
    const results = content.parts.filter((part) => part.functionResponse);
    if (results.length) {
      results.forEach((part, i) => out.push({ role: "tool", tool_call_id: open[i] ?? `call_${turn}_${i}`, content: JSON.stringify((part.functionResponse as Json).response ?? {}) }));
      continue;
    }
    const text = content.parts.filter((part) => typeof part.text === "string" && !part.thought).map((part) => String(part.text)).join("\n");
    if (content.role === "model") {
      const calls = content.parts.filter((part) => part.functionCall).map((part) => part.functionCall as { name: string; args?: Json });
      open = calls.map((_, i) => `call_${turn}_${i}`);
      out.push({ role: "assistant", content: text, ...(calls.length ? { tool_calls: calls.map((call, i) => ({ id: open[i], type: "function", function: { name: call.name, arguments: JSON.stringify(call.args ?? {}) } })) } : {}) });
      continue;
    }
    const files = content.parts.filter((part) => part.inlineData).map((part) => part.inlineData as { mimeType: string; data: string });
    if (files.some((file) => !file.mimeType.startsWith("image/"))) return null;
    out.push({ role: "user", content: files.length ? [{ type: "text", text }, ...files.map((file) => ({ type: "image_url", image_url: { url: `data:${file.mimeType};base64,${file.data}` } }))] : text });
  }
  return out;
}

const hasPictures = (messages: Json[]) => messages.some((message) => Array.isArray(message.content) && message.content.some((part: Json) => part.type === "image_url"));

/** Some open models put their thinking in the answer. */
export function stripThinking(text: string) {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

function parseArgs(raw: unknown): Json | null {
  if (raw && typeof raw === "object") return raw as Json;
  try {
    const value: unknown = JSON.parse(String(raw || "{}"));
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : null;
  } catch {
    return null;
  }
}

/** How long to leave a model alone after a failure. */
export function restMs(status: number, retryAfter: string | null) {
  if (status === 429) return Math.min(Math.max(Number(retryAfter) || 60, 5), 3600) * 1000;
  if (status === 401 || status === 403 || status === 402 || status === 404) return 5 * 60_000;
  return 0;
}

export async function runBackup(request: BackupRequest, targets: Target[], resting: Map<string, number>, fetcher: typeof fetch = fetch, timeoutMs = 45_000): Promise<BackupReply> {
  const pictures = hasPictures(request.messages);
  const problems: string[] = [];
  for (const target of targets) {
    if (pictures && !target.sees) continue;
    const id = `${target.via} ${target.model}`;
    if ((resting.get(id) ?? 0) > Date.now()) {
      problems.push(`${id}: resting after its limit`);
      continue;
    }
    try {
      const response = await fetcher(target.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${target.key}` },
        body: JSON.stringify({ model: target.model, messages: request.messages, ...(request.tools?.length ? { tools: request.tools.map((tool) => ({ type: "function", function: tool })) } : {}) }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const json = (await response.json().catch(() => ({}))) as { choices?: { message?: { content?: string | null; tool_calls?: { id?: string; function?: { name?: string; arguments?: unknown } }[] } }[]; error?: { message?: string } };
      if (!response.ok || json.error) {
        const rest = restMs(response.status, response.headers.get("retry-after"));
        if (rest) resting.set(id, Date.now() + rest);
        problems.push(`${id}: ${response.status} ${String(json.error?.message ?? "").slice(0, 140)}`);
        continue;
      }
      const message = json.choices?.[0]?.message;
      const text = stripThinking(message?.content ?? "");
      const calls = (message?.tool_calls ?? []).map((call, i) => ({ id: call.id ?? `call-${i}`, name: String(call.function?.name ?? ""), args: parseArgs(call.function?.arguments) }));
      // Half-written tool input must never be run.
      if (calls.some((call) => !call.name || !call.args) || (!text && !calls.length) || (request.usable && !request.usable(text))) {
        problems.push(`${id}: unusable reply`);
        continue;
      }
      return { text, calls: calls as BackupCall[], via: target.via };
    } catch (error) {
      problems.push(`${id}: ${error instanceof Error ? error.message.slice(0, 80) : "no answer"}`);
    }
  }
  throw new Error(problems.join("; ") || "No backup could take this request.");
}
