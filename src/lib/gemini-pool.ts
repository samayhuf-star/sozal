import "server-only";

import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { loadSettings, setSetting } from "@/lib/settings";
import { cachedSetting } from "@/lib/settings-cache";
import { parseGeminiKeys } from "@/lib/gemini-keys";
import {
  DEFAULT_DAILY_LIMIT,
  STATUS_LABELS,
  classifyGeminiFailure,
  exhaustedUntilFor,
  isQuotaPause,
  keyStatus,
  maskGeminiKey,
  orderedUsable,
  quotaDay,
  rolledUsage,
  usagePercent,
} from "@/lib/gemini-pool-core";

const GEMINI = "https://generativelanguage.googleapis.com/v1beta/models";

export class GeminiPoolError extends Error {}

function redact(text: string) {
  return text.replace(/key=[^&\s"]+/gi, "key=[redacted]").replace(/AQ\.[A-Za-z0-9_\-]{10,}/g, "[redacted]").replace(/AIza[A-Za-z0-9_\-]{10,}/g, "[redacted]").slice(0, 300);
}

let seedPromise: Promise<void> | null = null;

/**
 * First load: if the pool table is empty, import the Gemini keys already configured in Sozal
 * (admin override in AppSetting first, then GEMINI_API_KEY / GEMINI_API_KEYS env), de-duplicated, in order.
 */
export async function ensureGeminiPoolSeeded() {
  if (!seedPromise) {
    seedPromise = (async () => {
      const count = await prisma.geminiKey.count();
      if (count > 0) return;
      await loadSettings();
      const keys = parseGeminiKeys(cachedSetting("GEMINI_API_KEY"), process.env.GEMINI_API_KEY, process.env.GEMINI_API_KEYS);
      if (!keys.length) return;
      await prisma.geminiKey.createMany({
        data: keys.map((apiKey, i) => ({ label: `Gemini Key ${i + 1}`, position: i, apiKey, keyMask: maskGeminiKey(apiKey), dailyLimit: DEFAULT_DAILY_LIMIT })),
        skipDuplicates: true,
      });
      console.info(`[sozal] Gemini key pool seeded with ${keys.length} existing key(s)`);
    })().catch((error) => {
      seedPromise = null;
      throw error;
    });
  }
  return seedPromise;
}

/** Reset counters for rows whose quota day has rolled over. */
async function rollOver() {
  const today = quotaDay();
  await prisma.geminiKey.updateMany({
    where: { NOT: { usageDate: today } },
    data: { usageDate: today, requestsToday: 0, tokensToday: 0, errorsToday: 0 },
  });
  // Older builds paused the whole key until midnight when one model (for example the image model)
  // hit its own daily quota. Those pauses must not block chat or other models on the same key.
  const paused = await prisma.geminiKey.findMany({
    where: { exhaustedUntil: { gt: new Date() } },
    select: { id: true, lastError: true },
  });
  const quotaPaused = paused.filter((row) => isQuotaPause(row.lastError)).map((row) => row.id);
  if (quotaPaused.length) {
    await prisma.geminiKey.updateMany({
      where: { id: { in: quotaPaused } },
      data: { exhaustedUntil: null, exhaustedAt: null },
    });
  }
}

/** Per key + model cooldowns. A quota 429 applies only to the model that returned it. */
const modelCooldowns = new Map<string, number>();

function modelCooling(keyId: string, model: string, now = Date.now()) {
  const until = modelCooldowns.get(`${keyId}\n${model}`);
  return Boolean(until && until > now);
}

function coolModel(keyId: string, model: string, until: Date) {
  modelCooldowns.set(`${keyId}\n${model}`, until.getTime());
}

/** Keep the legacy GEMINI_API_KEY override in sync (ordered pool) so older readers still see every key. */
async function syncLegacySetting() {
  const rows = await prisma.geminiKey.findMany({ orderBy: { position: "asc" } });
  await setSetting("GEMINI_API_KEY", rows.map((r) => r.apiKey).join(","));
}

export type GeminiKeyView = {
  id: string;
  label: string;
  position: number;
  keyMask: string;
  enabled: boolean;
  dailyLimit: number;
  requestsToday: number;
  tokensToday: number;
  errorsToday: number;
  usagePercent: number;
  status: "active" | "standby" | "exhausted" | "disabled";
  statusLabel: string;
  exhaustedUntil: string | null;
  lastUsedAt: string | null;
  lastError: string | null;
};

/** Masked pool status for the Settings UI. Never includes raw keys. */
export async function listGeminiKeys(): Promise<GeminiKeyView[]> {
  await ensureGeminiPoolSeeded();
  await rollOver();
  const now = new Date();
  const rows = await prisma.geminiKey.findMany({ orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
  const activeId = orderedUsable(rows, now)[0]?.id ?? null;
  return rows.map((r) => {
    const usage = rolledUsage(r, now);
    const status = keyStatus(r, activeId, now);
    return {
      id: r.id,
      label: r.label,
      position: r.position,
      keyMask: r.keyMask,
      enabled: r.enabled,
      dailyLimit: r.dailyLimit,
      requestsToday: usage.requestsToday,
      tokensToday: usage.tokensToday,
      errorsToday: usage.errorsToday,
      usagePercent: usagePercent(r, now),
      status,
      statusLabel: STATUS_LABELS[status],
      exhaustedUntil: r.exhaustedUntil && r.exhaustedUntil > now ? r.exhaustedUntil.toISOString() : null,
      lastUsedAt: r.lastUsedAt ? r.lastUsedAt.toISOString() : null,
      lastError: r.lastError,
    };
  });
}

export type GeminiKeyInput = { id?: string | null; label?: string | null; apiKey?: string | null; enabled?: boolean | null; dailyLimit?: number | null; remove?: boolean | null };

/**
 * Save the pool from the Settings UI. Order of the array = failover order.
 * An entry with an id and an empty apiKey keeps its stored key; a new apiKey replaces it.
 */
export async function saveGeminiKeys(entries: GeminiKeyInput[]) {
  await ensureGeminiPoolSeeded();
  const existing = await prisma.geminiKey.findMany();
  const byId = new Map(existing.map((r) => [r.id, r]));
  const keep = entries.filter((e) => !e.remove);
  const seen = new Set<string>();
  const removeIds = new Set(entries.filter((e) => e.remove && e.id && byId.has(e.id)).map((e) => e.id as string));
  // Rows missing from the payload are removed too (the UI always sends the full list).
  for (const row of existing) if (!entries.some((e) => e.id === row.id)) removeIds.add(row.id);

  type Planned = { id?: string; apiKey: string; label: string; enabled: boolean; dailyLimit: number; position: number };
  const planned: Planned[] = [];
  keep.forEach((e, index) => {
    const prev = e.id ? byId.get(e.id) : undefined;
    const typed = (e.apiKey ?? "").trim();
    const apiKey = typed || prev?.apiKey || "";
    if (!apiKey) return; // empty new box: ignore
    if (/^(gsk_|sk-)/.test(apiKey) && typed) throw new GeminiPoolError(`Key #${index + 1} is not a Gemini key. Groq and OpenRouter keys have their own boxes in Admin > Integrations.`);
    if (!/^[A-Za-z0-9_.\-]{20,200}$/.test(apiKey)) throw new GeminiPoolError(`Key #${index + 1} does not look like a Gemini API key.`);
    if (seen.has(apiKey)) return; // duplicate: keep first
    seen.add(apiKey);
    const limit = Number(e.dailyLimit);
    planned.push({
      id: prev?.id,
      apiKey,
      label: (e.label ?? "").trim().slice(0, 60) || prev?.label || `Gemini Key ${index + 1}`,
      enabled: e.enabled === undefined || e.enabled === null ? (prev?.enabled ?? true) : Boolean(e.enabled),
      dailyLimit: Number.isFinite(limit) && limit >= 1 && limit <= 1_000_000 ? Math.round(limit) : (prev?.dailyLimit ?? DEFAULT_DAILY_LIMIT),
      position: planned.length,
    });
  });

  await prisma.$transaction(async (tx) => {
    if (removeIds.size) await tx.geminiKey.deleteMany({ where: { id: { in: [...removeIds] } } });
    // Temporarily move replaced keys out of the unique index to allow swaps.
    for (const p of planned) {
      if (p.id) {
        const prev = byId.get(p.id)!;
        if (prev.apiKey !== p.apiKey) await tx.geminiKey.update({ where: { id: p.id }, data: { apiKey: `__swap__${p.id}` } });
      }
    }
    for (const p of planned) {
      const dup = await tx.geminiKey.findUnique({ where: { apiKey: p.apiKey } });
      if (dup && dup.id !== p.id) await tx.geminiKey.delete({ where: { id: dup.id } });
    }
    for (const p of planned) {
      if (p.id) {
        const prev = byId.get(p.id)!;
        const replaced = prev.apiKey !== p.apiKey;
        await tx.geminiKey.update({
          where: { id: p.id },
          data: {
            apiKey: p.apiKey,
            keyMask: maskGeminiKey(p.apiKey),
            label: p.label,
            enabled: p.enabled,
            dailyLimit: p.dailyLimit,
            position: p.position,
            ...(replaced ? { requestsToday: 0, tokensToday: 0, errorsToday: 0, exhaustedAt: null, exhaustedUntil: null, lastError: null } : {}),
          },
        });
      } else {
        await tx.geminiKey.create({ data: { label: p.label, position: p.position, apiKey: p.apiKey, keyMask: maskGeminiKey(p.apiKey), enabled: p.enabled, dailyLimit: p.dailyLimit, usageDate: quotaDay() } });
      }
    }
  });
  await syncLegacySetting();
  return listGeminiKeys();
}

export async function resetGeminiUsage() {
  await ensureGeminiPoolSeeded();
  await prisma.geminiKey.updateMany({ data: { usageDate: quotaDay(), requestsToday: 0, tokensToday: 0, errorsToday: 0, exhaustedAt: null, exhaustedUntil: null, lastError: null } });
  return listGeminiKeys();
}

/** Check one stored key with a free models.list call (does not spend generate quota). */
export async function testGeminiKey(id: string) {
  const row = await prisma.geminiKey.findUnique({ where: { id } });
  if (!row) return { ok: false, message: "Key not found." };
  try {
    const res = await fetch(`${GEMINI}?pageSize=1`, { headers: { "x-goog-api-key": row.apiKey }, signal: AbortSignal.timeout(15_000) });
    if (res.ok) {
      if (row.exhaustedUntil && /rejected|invalid/i.test(row.lastError ?? "")) {
        await prisma.geminiKey.update({ where: { id }, data: { exhaustedUntil: null, lastError: null } });
      }
      return { ok: true, message: "Key works." };
    }
    const body = await res.text();
    return { ok: false, message: `Google answered ${res.status}: ${redact(body).slice(0, 160)}` };
  } catch {
    return { ok: false, message: "Could not reach Google." };
  }
}

async function recordSuccess(id: string, tokens: number) {
  const today = quotaDay();
  await prisma.$executeRaw`UPDATE "GeminiKey" SET
    "requestsToday" = CASE WHEN "usageDate" = ${today} THEN "requestsToday" + 1 ELSE 1 END,
    "tokensToday" = CASE WHEN "usageDate" = ${today} THEN "tokensToday" + ${tokens} ELSE ${tokens} END,
    "errorsToday" = CASE WHEN "usageDate" = ${today} THEN "errorsToday" ELSE 0 END,
    "usageDate" = ${today},
    "lastUsedAt" = NOW(),
    "updatedAt" = NOW()
    WHERE "id" = ${id}`;
}

async function recordFailure(id: string, status: number, body: string) {
  const now = new Date();
  const kind = classifyGeminiFailure(status, body);
  const until = exhaustedUntilFor(kind, now);
  const today = quotaDay(now);
  const message = `HTTP ${status} ${kind}: ${redact(body).slice(0, 200)}`;
  await prisma.geminiKey.update({
    where: { id },
    data: {
      errorsToday: { increment: 1 },
      lastError: message,
      ...(until ? { exhaustedAt: now, exhaustedUntil: until } : {}),
    },
  }).catch(() => undefined);
  void today;
  return kind;
}

export type GeminiPart = { text?: string; inlineData?: { mimeType: string; data: string } };

function httpError(status: number, body: string) {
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
  if (status === 429) return "Gemini rate-limited this request. Try again in a few minutes.";
  return `Gemini ${status}: ${text}`;
}

/**
 * Call Gemini generateContent through the key pool.
 * Picks the first enabled, non-exhausted key by position; on quota/rate/key errors marks that key
 * exhausted and immediately tries the next one. Fails only when every key is exhausted or the error
 * is not key-specific.
 */
export async function geminiGenerate(model: string, body: Record<string, unknown>, timeoutMs = 120_000): Promise<GeminiPart[]> {
  await ensureGeminiPoolSeeded();
  await rollOver();
  const tried = new Set<string>();
  let lastStatus = 0;
  let lastText = "";
  for (let attempt = 0; attempt < 50; attempt++) {
    const rows = await prisma.geminiKey.findMany({ orderBy: { position: "asc" } });
    if (!rows.length) throw new GeminiPoolError("Add a Gemini API key in Settings > Integrations to use AI in Sozal.");
    const next = orderedUsable(rows).find((r) => !tried.has(r.id) && !modelCooling(r.id, model));
    if (!next) break;
    tried.add(next.id);
    let status = 0;
    let text = "";
    try {
      const response = await fetch(`${GEMINI}/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": next.apiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      status = response.status;
      text = await response.text();
    } catch (error) {
      throw new Error(`Could not reach Gemini: ${error instanceof Error ? error.message : "network error"}`);
    }
    if (status >= 200 && status < 300) {
      let json: { candidates?: { content?: { parts?: GeminiPart[] } }[]; usageMetadata?: { totalTokenCount?: number } };
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error("Gemini returned something Sozal could not read.");
      }
      await recordSuccess(next.id, Math.max(0, Math.round(json.usageMetadata?.totalTokenCount ?? 0))).catch(() => undefined);
      return json.candidates?.[0]?.content?.parts ?? [];
    }
    lastStatus = status;
    lastText = text;
    const kind = classifyGeminiFailure(status, text);
    if (kind === "daily" || kind === "rate") {
      const until = exhaustedUntilFor(kind) ?? new Date(Date.now() + 60_000);
      coolModel(next.id, model, until);
      await prisma.geminiKey.update({
        where: { id: next.id },
        data: { errorsToday: { increment: 1 }, lastError: `HTTP ${status} ${kind} ${model}: ${redact(text).slice(0, 180)}` },
      }).catch(() => undefined);
      console.warn(`[sozal] Gemini key #${next.position + 1} (${next.keyMask}) hit ${status} (${kind}) on ${model}; trying the next key for this model`);
      continue;
    }
    if (status === 503 || status === 500) {
      console.warn(`[sozal] Gemini key #${next.position + 1} (${next.keyMask}) got ${status} on ${model}; trying the next key`);
      continue;
    }
    const recorded = await recordFailure(next.id, status, text);
    if (recorded === "other") throw new Error(httpError(status, text));
    console.warn(`[sozal] Gemini key #${next.position + 1} (${next.keyMask}) failed with ${status} (${recorded}); failing over to the next key`);
  }
  if (lastStatus) throw new Error(`All Gemini keys are exhausted or rejected. Last error: ${httpError(lastStatus, lastText)}`);
  throw new GeminiPoolError("All Gemini keys are exhausted, cooling down, or disabled. They reset at midnight Pacific time, or add another key in Settings > Integrations.");
}

/** The key the pool would use next (for services that call Gemini themselves, e.g. the clipper). */
export async function currentGeminiKey(): Promise<string | null> {
  try {
    await ensureGeminiPoolSeeded();
    await rollOver();
    const rows = await prisma.geminiKey.findMany({ orderBy: { position: "asc" } });
    const pick = orderedUsable(rows)[0];
    if (pick) return pick.apiKey;
  } catch {
    // fall through to legacy configuration
  }
  await loadSettings();
  return parseGeminiKeys(env("GEMINI_API_KEY"), env("GEMINI_API_KEYS"))[0] ?? null;
}

/** Number of enabled keys in the pool (falls back to legacy configuration if the table is unavailable). */
export async function geminiPoolSize(): Promise<number> {
  try {
    await ensureGeminiPoolSeeded();
    const n = await prisma.geminiKey.count({ where: { enabled: true } });
    if (n) return n;
  } catch {
    // fall through
  }
  await loadSettings();
  return parseGeminiKeys(env("GEMINI_API_KEY"), env("GEMINI_API_KEYS")).length;
}
