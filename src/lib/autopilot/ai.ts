import "server-only";

import { askBackup, backupConfigured } from "@/lib/ai-backup";
import { toChatMessages } from "@/lib/ai-backup-core";
import { env } from "@/lib/env";
import { geminiGenerate, geminiPoolSize, type GeminiPart } from "@/lib/gemini-pool";
import type { CaptionProvider } from "@/lib/autopilot/types";

export class AutopilotSetupError extends Error {}

/** True when this server is set to write sample posts without calling any AI service. */
export function autopilotMock() {
  return process.env.AUTOPILOT_MOCK === "1";
}

/** Sozal writes with Gemini (Settings > Integrations key pool); Groq and OpenRouter stand in when it can't answer. */
export function defaultCaptionProvider(): CaptionProvider {
  return "GEMINI";
}

const gemini = geminiGenerate;

function parsePlanJson<T>(raw: string): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    const match = raw.match(/[[{][\s\S]*[\]}]/);
    if (match) return JSON.parse(match[0]) as T;
    throw new Error("The writer did not return a plan Sozal could read.");
  }
}

type Contents = { role: string; parts: GeminiPart[] }[];

/** Run a Gemini text request; when it fails, ask Groq and then OpenRouter. Pictures and clips stay on Gemini. */
async function textOr(contents: Contents, run: () => Promise<GeminiPart[]>, json: boolean): Promise<string> {
  try {
    return (await run()).map((part) => part.text ?? "").join("");
  } catch (cause) {
    const messages = (await backupConfigured()) ? toChatMessages(json ? "Reply with only the JSON that is asked for, with no other text." : null, contents) : null;
    if (!messages) throw cause;
    try {
      return (await askBackup({ messages, usable: json ? readable : undefined })).text;
    } catch (error) {
      console.warn("[sozal] backup writers failed:", error instanceof Error ? error.message : error);
      throw cause;
    }
  }
}

function readable(text: string) {
  try {
    parsePlanJson(text);
    return true;
  } catch {
    return false;
  }
}

async function writeJsonGemini<T>(prompt: string, model = env("AUTOPILOT_TEXT_MODEL") ?? "gemini-2.5-flash"): Promise<T> {
  const contents: Contents = [{ role: "user", parts: [{ text: prompt }] }];
  const text = await textOr(contents, () => gemini(model, { contents, generationConfig: { responseMimeType: "application/json", temperature: 0.9 } }), true);
  return parsePlanJson<T>(text.trim());
}

/** Ask Gemini (key pool) for JSON and parse it, with Groq and OpenRouter as backups. */
export async function writeJson<T>(prompt: string, _provider?: CaptionProvider): Promise<T> {
  void _provider;
  return writeJsonGemini<T>(prompt);
}

/** Models that just failed for a reason of their own (overload, no access) rest, so a long run does not wait on them each time. */
const resting = new Map<string, number>();
const REST_MS = 10 * 60_000;

/**
 * For work where quality shows on screen: the stronger model first, the everyday one when the keys cannot use it.
 * Gemini 3.x no longer takes a temperature, so none is sent.
 */
export async function writeJsonBest<T>(prompt: string, media: { mimeType: string; body: Buffer }[] = []): Promise<T> {
  const contents = [{ role: "user", parts: [...media.map((item) => ({ inlineData: { mimeType: item.mimeType, data: item.body.toString("base64") } })), { text: prompt }] }];
  const models = [...new Set([env("AUTOPILOT_BEST_MODEL") ?? "gemini-3.6-flash", "gemini-3.5-flash", env("AUTOPILOT_TEXT_MODEL") ?? "gemini-2.5-flash"])];
  const ready = models.filter((model, i) => i === models.length - 1 || (resting.get(model) ?? 0) < Date.now());
  let last: unknown;
  for (const model of ready) {
    try {
      const parts = await gemini(model, { contents, generationConfig: { responseMimeType: "application/json" } });
      return parsePlanJson<T>(parts.map((part) => part.text ?? "").join("").trim());
    } catch (error) {
      last = error;
      resting.set(model, Date.now() + REST_MS);
      console.warn(`[sozal] ${model} could not answer:`, error instanceof Error ? error.message.slice(0, 160) : error);
    }
  }
  // Every Gemini model failed: the backups get one try before the work stops.
  return parsePlanJson<T>((await textOr(contents, () => Promise.reject(last), true)).trim());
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
  return (await geminiPoolSize()) > 0;
}

/** fal.ai is disabled: Sozal uses Gemini exclusively, so AI video always uses Gemini scenes. */
export async function falConfigured() {
  return false;
}

/** Ask the Gemini key pool for SVG scene artwork (text output), returned as raw reply text. */
export async function writeSceneSvg(prompt: string) {
  const model = env("AUTOPILOT_SVG_MODEL") ?? env("AUTOPILOT_TEXT_MODEL") ?? "gemini-3.5-flash-lite";
  const contents: Contents = [{ role: "user", parts: [{ text: prompt }] }];
  return textOr(contents, () => gemini(model, { contents, generationConfig: { temperature: 0.9, maxOutputTokens: 20000 } }), false);
}

/** fal.ai video clips are disabled: Sozal uses Gemini exclusively. AI video is rendered from Gemini scenes. */
export async function generateVideoClip(_prompt: string, _seconds: 5 | 10): Promise<Buffer> {
  void _prompt;
  void _seconds;
  throw new AutopilotSetupError("Sozal uses Gemini exclusively; fal.ai video clips are disabled.");
}

/** Ask Gemini for JSON about real media (audio and still frames sent inline). Used to describe a video from what is in it. */
export async function writeJsonFromMedia<T>(prompt: string, media: { mimeType: string; body: Buffer }[]): Promise<T> {
  const model = env("AUTOPILOT_TEXT_MODEL") ?? "gemini-2.5-flash";
  const contents: Contents = [{ role: "user", parts: [...media.map((item) => ({ inlineData: { mimeType: item.mimeType, data: item.body.toString("base64") } })), { text: prompt }] }];
  const text = await textOr(contents, () => gemini(model, { contents, generationConfig: { responseMimeType: "application/json", temperature: 0.5 } }), true);
  return parsePlanJson<T>(text.trim());
}
