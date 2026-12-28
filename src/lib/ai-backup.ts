import "server-only";

import { backupTargets, runBackup, type BackupRequest } from "@/lib/ai-backup-core";
import { env } from "@/lib/env";
import { loadSettings } from "@/lib/settings";

const resting = new Map<string, number>();

function targets() {
  return backupTargets({ groq: env("GROQ_API_KEY"), openrouter: env("OPENROUTER_API_KEY") }, { groq: env("GROQ_MODEL"), openrouter: env("OPENROUTER_MODEL") });
}

/** True when a Groq or OpenRouter key is saved in Admin > Integrations. */
export async function backupConfigured() {
  await loadSettings();
  return targets().length > 0;
}

/** Groq, then OpenRouter. Throws when neither could answer. */
export async function askBackup(request: BackupRequest) {
  await loadSettings();
  const reply = await runBackup(request, targets(), resting);
  console.info(`[sozal] Gemini could not answer; ${reply.via} did`);
  return reply;
}
