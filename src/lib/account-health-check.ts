import "server-only";

import type { AccountHealth } from "@prisma/client";

import { MOVED_TO_ANOTHER_BRAND, REMOVED_BY_YOU, healthFromRemoteStatus } from "@/lib/account-health";
import { prisma } from "@/lib/db";
import { notifyWorkspace } from "@/lib/notifications";
import { platformById } from "@/lib/platforms";
import { postForMe } from "@/lib/postforme";
import { DIVI_MOOD_WORKSPACE_ID } from "@/lib/sync-accounts";

/** A live check is reused for this long (Stats page loads, alerts). */
export const HEALTH_CACHE_MS = 10 * 60_000;
const EXPIRING_SOON_MS = 7 * 24 * 60 * 60_000;
/** Networks whose access tokens last 1-2 hours and are renewed by Post for Me on use, so an old expiry date is normal. */
const SHORT_LIVED_TOKENS = new Set(["X", "YOUTUBE"]);

function parseDate(value: string | null | undefined) {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time) : null;
}

export type HealthCheckResult = {
  live: boolean;
  cached: boolean;
  checked: number;
  changed: number;
  disconnected: number;
};

/**
 * Ask Post for Me (`GET /v1/social-accounts`) for each account's real connection status and
 * write it to SocialAccount.health / healthDetail / tokenExpiresAt / healthCheckedAt.
 * Cached for 10 minutes unless `force`. Never moves accounts between brands (sync-accounts does that).
 */
export async function checkAccountHealth(options?: { workspaceIds?: string[]; force?: boolean }): Promise<HealthCheckResult> {
  const adapter = postForMe();
  const where = {
    postformeAccountId: { not: null },
    workspaceId: options?.workspaceIds ? { in: options.workspaceIds.filter((id) => id !== DIVI_MOOD_WORKSPACE_ID) } : { not: DIVI_MOOD_WORKSPACE_ID },
    // Rows left behind when an account changed brand share its Post for Me id: checking them would bring them back to life.
    // A plain NOT would also drop rows whose detail is null.
    OR: [{ healthDetail: null }, { healthDetail: { notIn: [REMOVED_BY_YOU, MOVED_TO_ANOTHER_BRAND] } }],
  };
  const locals = await prisma.socialAccount.findMany({ where });
  const result: HealthCheckResult = { live: adapter.mode === "live", cached: false, checked: 0, changed: 0, disconnected: 0 };
  if (adapter.mode !== "live" || locals.length === 0) return result;

  const freshSince = Date.now() - HEALTH_CACHE_MS;
  if (!options?.force && locals.every((row) => row.healthCheckedAt && row.healthCheckedAt.getTime() > freshSince)) {
    return { ...result, cached: true, checked: locals.length };
  }

  const { accounts, complete } = await adapter.listAccounts();
  const remoteById = new Map(accounts.map((account) => [account.id, account]));
  // If the list shares nothing with our records the key belongs to another project: don't mark everything gone.
  const overlap = locals.some((row) => row.postformeAccountId && remoteById.has(row.postformeAccountId));
  const now = new Date();

  for (const local of locals) {
    const remote = local.postformeAccountId ? remoteById.get(local.postformeAccountId) : undefined;
    let health: AccountHealth = local.health;
    let detail: string | null = local.healthDetail;
    let tokenExpiresAt: Date | null = local.tokenExpiresAt;

    if (remote) {
      health = healthFromRemoteStatus(remote.status);
      tokenExpiresAt = parseDate(remote.tokenExpiresAt) ?? tokenExpiresAt;
      if (health === "HEALTHY" && tokenExpiresAt && !SHORT_LIVED_TOKENS.has(String(local.platform)) && tokenExpiresAt.getTime() - now.getTime() < EXPIRING_SOON_MS) {
        health = tokenExpiresAt.getTime() < now.getTime() ? "RECONNECT" : "EXPIRING";
      }
      const status = remote.status ? remote.status.toLowerCase() : "connected";
      detail =
        health === "HEALTHY"
          ? `Post for Me reports "${status}".`
          : health === "EXPIRING"
            ? `Access expires ${tokenExpiresAt?.toISOString().slice(0, 10)}. Reconnect before then.`
            : `Post for Me reports "${status}". Reconnect this account.`;
    } else if (complete && overlap && local.health !== "DISCONNECTED") {
      health = "DISCONNECTED";
      detail = "Not found in Post for Me any more. Reconnect it.";
    } else if (!remote) {
      // Unknown (list incomplete or already disconnected): leave as is, just stamp the check.
      await prisma.socialAccount.update({ where: { id: local.id }, data: { healthCheckedAt: now } });
      result.checked += 1;
      continue;
    }

    const changed = health !== local.health;
    await prisma.socialAccount.update({
      where: { id: local.id },
      data: {
        health,
        healthDetail: detail,
        tokenExpiresAt,
        healthCheckedAt: now,
        ...(health === "DISCONNECTED" && !local.disconnectedAt ? { disconnectedAt: now } : {}),
        ...(health === "HEALTHY" && local.disconnectedAt && remote ? { disconnectedAt: null } : {}),
      },
    });
    result.checked += 1;
    if (health !== "HEALTHY") result.disconnected += 1;
    if (changed) {
      result.changed += 1;
      if (health !== "HEALTHY") await notifyHealthChange(local.workspaceId, local.platform, local.username, health, tokenExpiresAt);
    }
  }
  return result;
}

async function notifyHealthChange(workspaceId: string, platform: string, username: string, health: AccountHealth, expires: Date | null) {
  const network = platformById(platform)?.label ?? platform;
  const handle = username.startsWith("@") ? username : `@${username}`;
  const expiring = health === "EXPIRING";
  await notifyWorkspace(workspaceId, {
    kind: expiring || health === "RECONNECT" ? "TOKEN_EXPIRED" : "ACCOUNT_DISCONNECTED",
    severity: expiring ? "warning" : "error",
    title: expiring ? `${network} ${handle} access expires soon` : `${network} ${handle} is disconnected`,
    body: expiring
      ? `Access expires ${expires?.toISOString().slice(0, 10)}. Reconnect so scheduled posts keep going out.`
      : "Scheduled posts to this account will fail until you reconnect it.",
    actionUrl: "/dashboard/accounts",
    actionLabel: "Reconnect",
    dedupeKey: `health:${workspaceId}:${platform}:${username}:${health}`,
  });
}
