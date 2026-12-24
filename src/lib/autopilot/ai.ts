import "server-only";

import { request as httpRequest } from "node:http";
import { env } from "@/lib/env";
import { parseGeminiKeys, shouldTryNextGeminiKey } from "@/lib/gemini-keys";
import { loadSettings } from "@/lib/settings";
import { isModelMissing, ollamaModelCandidates, ollamaNumCtx, DEFAULT_OLLAMA_MODEL } from "@/lib/autopilot/ollama-config";
import type { CaptionProvider } from "@/lib/autopilot/types";

const GEMINI = "https://generativelanguage.googleapis.com/v1beta/models";
const OLLAMA_TIMEOUT_MS = 1_200_000;

/** POST JSON with a real socket timeout. Node fetch (undici) caps header/body wait at 5 minutes, which is too short for CPU Ollama. */
function postJson(url: string, body: unknown, timeoutMs: number): Promise<{ ok: boolean; status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const req = httpRequest(
      {
        hostname: target.hostname,
        port: target.port || "80",
        path: `${target.pathname}${target.search}`,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        res.on("end", () => {
          const status = res.statusCode ?? 0;
          resolve({ ok: status >= 200 && status < 300, status, text: Buffer.concat(chunks).toString("utf8") });
        });
      },
    );
    req.on("timeout", () => {
      req.destroy();
      const error = new Error("timeout");
      error.name = "TimeoutError";
      reject(error);
    });
    req.on("error", reject);
    req.write(JSON.stringify(body));
    req.end();
  });
}

export class AutopilotSetupError extends Error {}

function redact(text: string) {
  return text.replace(/key=[^&\s"]+/gi, "key=[redacted]").slice(0, 300);
}

/** All configured Gemini keys, in priority order (GEMINI_API_KEY may hold one key or a comma separated pool). */
async function geminiKeys() {
  await loadSettings();
  const keys = parseGeminiKeys(env("GEMINI_API_KEY"), env("GEMINI_API_KEYS"));
  if (!keys.length) throw new AutopilotSetupError("Add a Gemini API key in Admin > Integrations to write posts.");
  return keys;
}

/** True when this server is set to write sample posts without calling any AI service. */
export function autopilotMock() {
  return process.env.AUTOPILOT_MOCK === "1";
}

export function defaultCaptionProvider(): CaptionProvider {
  const raw = (env("AUTOPILOT_CAPTION_PROVIDER") ?? "OLLAMA").trim().toUpperCase();
  return raw === "GEMINI" ? "GEMINI" : "OLLAMA";
}

export function ollamaBaseUrl() {
  return (env("AUTOPILOT_OLLAMA_URL") ?? "http://127.0.0.1:11434").replace(/\/$/, "");
}

export function ollamaModel() {
  return env("AUTOPILOT_OLLAMA_MODEL") ?? DEFAULT_OLLAMA_MODEL;
}

/** Quick check that the local Ollama server answers. */
export async function ollamaReady() {
  try {
    const response = await fetch(`${ollamaBaseUrl()}/api/tags`, { signal: AbortSignal.timeout(4_000) });
    return response.ok;
  } catch {
    return false;
  }
}

type GeminiPart = { text?: string; inlineData?: { mimeType: string; data: string } };

function geminiHttpError(status: number, body: string) {
  const text = redact(body);
  if (/free tier is not available|set up billing|billing/i.test(text)) {
    return "Gemini key rejected by Google because this project has no billing set up. The Gemini API free tier is not available for this project.";
  }
  if (status === 403 || /PERMISSION_DENIED|ACCESS_DENIED/i.test(text)) {
    return "Gemini key rejected by Google. Use a key from a Google Cloud project with the Generative Language API enabled.";
  }
  if (status === 400 && /API_KEY_INVALID|API key not valid|INVALID_ARGUMENT/i.test(text)) {
    return "Gemini key rejected by Google. The key is invalid.";
  }
  if (status === 429) {
    return "Gemini rate-limited this request. Try again in a few minutes.";
  }
  return `Gemini ${status}: ${text}`;
}

async function gemini(model: string, body: Record<string, unknown>) {
  const keys = await geminiKeys();
  let status = 0;
  let text = "";
  for (let i = 0; i < keys.length; i++) {
    const response = await fetch(`${GEMINI}/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": keys[i] },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });
    status = response.status;
    text = await response.text();
    if (response.ok) break;
    // Key pool: on quota/rate limit or a rejected key, rotate to the next configured key.
    if (i < keys.length - 1 && shouldTryNextGeminiKey(status, text)) {
      console.warn(`[sozal] Gemini key #${i + 1} of ${keys.length} failed with ${status}, trying the next key`);
      continue;
    }
    throw new Error(geminiHttpError(status, text));
  }
  const json = JSON.parse(text) as { candidates?: { content?: { parts?: GeminiPart[] } }[] };
  return json.candidates?.[0]?.content?.parts ?? [];
}

function parsePlanJson<T>(raw: string): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    const match = raw.match(/[[{][\s\S]*[\]}]/);
    if (match) return JSON.parse(match[0]) as T;
    throw new Error("The writer did not return a plan Sozal could read.");
  }
}

async function writeJsonGemini<T>(prompt: string): Promise<T> {
  const model = env("AUTOPILOT_TEXT_MODEL") ?? "gemini-2.5-flash";
  const parts = await gemini(model, {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: "application/json", temperature: 0.9 },
  });
  return parsePlanJson<T>(parts.map((part) => part.text ?? "").join("").trim());
}

async function writeJsonOllama<T>(prompt: string): Promise<T> {
  const base = ollamaBaseUrl();
  const models = ollamaModelCandidates(env("AUTOPILOT_OLLAMA_MODEL"), env("AUTOPILOT_OLLAMA_FALLBACK_MODELS"));
  const numCtx = ollamaNumCtx(env("AUTOPILOT_OLLAMA_NUM_CTX"));
  let lastError = "";
  for (const model of models) {
    let response: { ok: boolean; status: number; text: string };
    try {
      response = await postJson(
        `${base}/api/chat`,
        { model, stream: false, format: "json", messages: [{ role: "user", content: prompt }], options: { temperature: 0.8, num_ctx: numCtx } },
        OLLAMA_TIMEOUT_MS,
      );
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError" || /timed? ?out/i.test(error.message));
      // Server unreachable or too slow: another model on the same server will not help.
      lastError = timedOut
        ? `The local Ollama model ${model} timed out after 20 minutes. Try a smaller batch, or check the Ollama server.`
        : `Cannot reach the local Ollama server at ${base}. Check that Ollama is running and the tunnel to it is up (port 11434).`;
      break;
    }
    if (!response.ok) {
      if (isModelMissing(response.status, response.text)) {
        lastError = `Ollama model ${model} is not installed on the server.`;
        continue; // try the next configured model
      }
      lastError = `The local Ollama model did not answer (${response.status}). ${redact(response.text)}`;
      break;
    }
    try {
      const json = JSON.parse(response.text) as { message?: { content?: string }; error?: string };
      if (json.error) {
        lastError = `Ollama: ${redact(json.error)}`;
        if (isModelMissing(200, json.error)) continue;
        break;
      }
      return parsePlanJson<T>((json.message?.content ?? "").trim());
    } catch (error) {
      lastError = `Ollama (${model}) returned something Sozal could not read: ${error instanceof Error ? error.message : "bad reply"}`;
      break;
    }
  }
  // Optional graceful fallback to Gemini when a key is configured; otherwise a clear, handled setup error (never a crash).
  await loadSettings();
  if (parseGeminiKeys(env("GEMINI_API_KEY"), env("GEMINI_API_KEYS")).length && env("AUTOPILOT_OLLAMA_FALLBACK_TO_GEMINI") !== "0") {
    console.warn("[sozal] Ollama failed, falling back to Gemini:", lastError);
    return writeJsonGemini<T>(prompt);
  }
  throw new AutopilotSetupError(lastError || "The local Ollama server is not available.");
}

/** Ask the caption model for JSON and parse it. Defaults to local Ollama. */
export async function writeJson<T>(prompt: string, provider?: CaptionProvider): Promise<T> {
  const chosen = provider ?? defaultCaptionProvider();
  if (chosen === "GEMINI") return writeJsonGemini(prompt);
  return writeJsonOllama(prompt);
}

/** One AI picture, returned as image bytes. */
export async function generateImage(prompt: string, aspectRatio: "4:5" | "9:16" | "1:1") {
  const model = env("AUTOPILOT_IMAGE_MODEL") ?? "gemini-2.5-flash-image";
  const parts = await gemini(model, {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio } },
  });
  const image = parts.find((part) => part.inlineData?.data);
  if (!image?.inlineData) throw new Error("The picture service returned no image.");
  return { body: Buffer.from(image.inlineData.data, "base64"), contentType: image.inlineData.mimeType || "image/png" };
}

/** True when at least one Gemini API key is configured (Admin > Integrations pool or env). */
export async function geminiConfigured() {
  await loadSettings();
  return parseGeminiKeys(env("GEMINI_API_KEY"), env("GEMINI_API_KEYS")).length > 0;
}

/** True when a fal.ai key is configured. */
export async function falConfigured() {
  await loadSettings();
  return Boolean(env("FAL_KEY"));
}

/** Ask the Gemini key pool for SVG scene artwork (text output), returned as raw reply text. */
export async function writeSceneSvg(prompt: string) {
  const model = env("AUTOPILOT_SVG_MODEL") ?? env("AUTOPILOT_TEXT_MODEL") ?? "gemini-3.5-flash-lite";
  const parts = await gemini(model, {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.9, maxOutputTokens: 20000 },
  });
  return parts.map((part) => part.text ?? "").join("");
}

/** One short AI video clip (fal.ai queue), returned as MP4 bytes. */
export async function generateVideoClip(prompt: string, seconds: 5 | 10) {
  await loadSettings();
  const key = env("FAL_KEY");
  if (!key) throw new AutopilotSetupError("Add a fal.ai key in Admin > Integrations to make AI video clips.");
  const model = env("AUTOPILOT_VIDEO_MODEL") ?? "fal-ai/kling-video/v2.6/pro/text-to-video";
  const headers = { Authorization: `Key ${key}`, "Content-Type": "application/json" };
  const submit = await fetch(`https://queue.fal.run/${model}`, {
    method: "POST",
    headers,
    body: JSON.stringify({ prompt, duration: String(seconds), aspect_ratio: "9:16", generate_audio: false }),
    signal: AbortSignal.timeout(60_000),
  });
  const submitted = (await submit.json().catch(() => ({}))) as { status_url?: string; response_url?: string; detail?: unknown };
  if (!submit.ok || !submitted.status_url || !submitted.response_url) {
    throw new Error(`fal.ai ${submit.status}: ${redact(JSON.stringify(submitted.detail ?? submitted))}`);
  }
  const deadline = Date.now() + 12 * 60_000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 8000));
    const status = (await (await fetch(submitted.status_url, { headers })).json().catch(() => ({}))) as { status?: string };
    if (status.status === "COMPLETED") break;
    if (status.status && !["IN_QUEUE", "IN_PROGRESS"].includes(status.status)) throw new Error(`fal.ai clip ${status.status.toLowerCase()}.`);
  }
  const result = (await (await fetch(submitted.response_url, { headers })).json().catch(() => ({}))) as { video?: { url?: string } };
  const url = result.video?.url;
  if (!url) throw new Error("fal.ai finished without a video.");
  const file = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!file.ok) throw new Error(`Could not download the clip (${file.status}).`);
  return Buffer.from(await file.arrayBuffer());
}

/** Ask Gemini for JSON about real media (audio and still frames sent inline). Used to describe a video from what is in it. */
export async function writeJsonFromMedia<T>(prompt: string, media: { mimeType: string; body: Buffer }[]): Promise<T> {
  const model = env("AUTOPILOT_TEXT_MODEL") ?? "gemini-2.5-flash";
  const parts = await gemini(model, {
    contents: [{ role: "user", parts: [...media.map((item) => ({ inlineData: { mimeType: item.mimeType, data: item.body.toString("base64") } })), { text: prompt }] }],
    generationConfig: { responseMimeType: "application/json", temperature: 0.5 },
  });
  return parsePlanJson<T>(parts.map((part) => part.text ?? "").join("").trim());
}
