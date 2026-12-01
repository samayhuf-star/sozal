import "server-only";

import { audit } from "@/lib/audit";
import { appUrl, env } from "@/lib/env";
import { redactUpstream } from "@/lib/postforme/live";
import { setSetting } from "@/lib/settings";

const BASE = "https://api.postforme.dev";
export const POSTFORME_WEBHOOK_EVENTS = [
  "social.post.created",
  "social.post.updated",
  "social.post.deleted",
  "social.post.result.created",
  "social.account.created",
  "social.account.updated",
];

export function postForMeWebhookUrl() {
  return `${appUrl()}/api/postforme/webhook`;
}

async function call(path: string, key: string, init?: RequestInit) {
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!response.ok) throw new Error(`Post for Me ${response.status}: ${redactUpstream(text)}`);
  return body as Record<string, unknown> | null;
}

/**
 * Registers Sozal's /api/postforme/webhook with Post for Me and stores the returned secret
 * as POSTFORME_WEBHOOK_SECRET. Older webhooks pointing at the same URL are replaced,
 * because Post for Me only reveals a secret when a webhook is created.
 */
export async function registerPostForMeWebhook(actorId?: string | null) {
  const key = env("POSTFORME_API_KEY");
  if (!key) return { ok: false as const, error: "Set the Post for Me API key first." };
  const url = postForMeWebhookUrl();
  try {
    const existing = await call(`/v1/webhooks?url=${encodeURIComponent(url)}&limit=100`, key);
    const rows = Array.isArray(existing?.data) ? (existing.data as Record<string, unknown>[]) : [];
    for (const row of rows) {
      if (row.url === url && typeof row.id === "string") {
        await call(`/v1/webhooks/${encodeURIComponent(row.id)}`, key, { method: "DELETE" });
      }
    }
    const created = await call("/v1/webhooks", key, {
      method: "POST",
      body: JSON.stringify({ url, event_types: POSTFORME_WEBHOOK_EVENTS }),
    });
    const secret = typeof created?.secret === "string" ? created.secret : null;
    if (!secret) return { ok: false as const, error: "Post for Me created the webhook but returned no secret." };
    await setSetting("POSTFORME_WEBHOOK_SECRET", secret, actorId);
    await audit({
      actorId: actorId ?? null,
      action: "integration.postforme_webhook.register",
      entityType: "integration",
      entityId: "POSTFORME_WEBHOOK_SECRET",
      metadata: { url, replaced: rows.length, webhookId: typeof created?.id === "string" ? created.id : null },
    });
    return { ok: true as const, url };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "Post for Me request failed." };
  }
}
