import "server-only";

import { signupsFlag } from "@/lib/allowlist";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { APP_NAME, APP_TAGLINE } from "@/lib/brand";
import { TRIAL_DAYS } from "@/lib/pricing";
import { cachedSetting, replaceSettingsCache, setCachedSetting } from "@/lib/settings-cache";

export const SETTING_KEYS = {
  trialDays: "trialDays",
  signupsEnabled: "signupsEnabled",
  emailFrom: "EMAIL_FROM",
  appName: "appName",
  tagline: "tagline",
} as const;

const INTEGRATION_KEYS = [
  "POSTFORME_API_KEY",
  "POSTFORME_WEBHOOK_SECRET",
  "YOUTUBE_API_KEY",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "GEMINI_API_KEY",
  "GROQ_API_KEY",
  "OPENROUTER_API_KEY",
  "FAL_KEY",
  "ANTHROPIC_API_KEY",
  "OPENAI_API_KEY",
  "XAI_API_KEY",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
] as const;

export type IntegrationKey = (typeof INTEGRATION_KEYS)[number];

export const INTEGRATION_KEY_LIST = INTEGRATION_KEYS;

let loadedAt = 0;

export async function refreshSettingsCache() {
  const rows = await prisma.appSetting.findMany();
  replaceSettingsCache(rows);
  loadedAt = Date.now();
}

async function ensureCache() {
  if (Date.now() - loadedAt > 30_000 || loadedAt === 0) {
    await refreshSettingsCache();
  }
}

/** Make sure admin-saved settings (including integration keys) are loaded in this process. */
export async function loadSettings() {
  await ensureCache().catch((error) => {
    console.error("[sozal] could not load settings", error);
  });
}

export async function getSetting(key: string) {
  await ensureCache();
  return cachedSetting(key);
}

export async function setSetting(key: string, value: string, updatedById?: string | null) {
  const trimmed = value.trim();
  if (!trimmed) {
    await prisma.appSetting.deleteMany({ where: { key } });
    setCachedSetting(key, null);
    return;
  }
  await prisma.appSetting.upsert({
    where: { key },
    create: { key, value: trimmed, updatedById: updatedById ?? null },
    update: { value: trimmed, updatedById: updatedById ?? null },
  });
  setCachedSetting(key, trimmed);
}

export async function getTrialDays() {
  const raw = await getSetting(SETTING_KEYS.trialDays);
  const n = raw ? Number.parseInt(raw, 10) : NaN;
  if (Number.isFinite(n) && n >= 0 && n <= 90) return n;
  return TRIAL_DAYS;
}

export async function signupsEnabled() {
  const raw = await getSetting(SETTING_KEYS.signupsEnabled);
  // Closed by default: a missing row must never mean "open signups".
  return signupsFlag(raw);
}

export async function getAppName() {
  return (await getSetting(SETTING_KEYS.appName)) ?? APP_NAME;
}

export async function getTagline() {
  return (await getSetting(SETTING_KEYS.tagline)) ?? APP_TAGLINE;
}

export async function getEmailFrom() {
  return (await getSetting(SETTING_KEYS.emailFrom)) ?? env("EMAIL_FROM");
}

export function maskSecret(value: string | undefined | null) {
  if (!value) return null;
  const v = value.trim();
  if (!v) return null;
  if (v.length <= 8) return "••••";
  return `${v.slice(0, 3)}••••${v.slice(-4)}`;
}

export function describeSecret(name: string) {
  const override = cachedSetting(name);
  const fromEnv = process.env[name]?.trim();
  const active = override || fromEnv || "";
  return {
    name,
    configured: Boolean(active),
    source: override ? ("override" as const) : fromEnv ? ("environment" as const) : ("unset" as const),
    masked: maskSecret(active),
  };
}

export async function integrationStatus() {
  await ensureCache();
  return INTEGRATION_KEYS.map((name) => describeSecret(name));
}
