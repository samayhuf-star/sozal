import "server-only";

import type { AccountHealth, Prisma, SocialAccount } from "@prisma/client";

import { MOVED_TO_ANOTHER_BRAND, REMOVED_BY_YOU, healthFromRemoteStatus } from "@/lib/account-health";
import { prisma } from "@/lib/db";
import { notifyWorkspace } from "@/lib/notifications";
import { platformById } from "@/lib/platforms";
import { postForMe } from "@/lib/postforme";
import type { RemoteAccount } from "@/lib/postforme/types";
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

// Rows left behind when an account changed brand share its Post for Me id: checking them would bring them back to life.
// A plain NOT would also drop rows whose detail is null.
const CHECKED = { OR: [{ healthDetail: null }, { healthDetail: { notIn: [REMOVED_BY_YOU, MOVED_TO_ANOTHER_BRAND] } }] } satisfies Prisma.SocialAccountWhereInput;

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
    ...CHECKED,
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
    let next: Health;
    if (remote) next = judge(local, remote, now);
    else if (complete && overlap && local.health !== "DISCONNECTED") {
      next = { health: "DISCONNECTED", detail: "Not found in Post for Me any more. Reconnect it.", tokenExpiresAt: local.tokenExpiresAt };
    } else {
      // Unknown (list incomplete or already disconnected): leave as is, just stamp the check.
      await prisma.socialAccount.update({ where: { id: local.id }, data: { healthCheckedAt: now } });
      result.checked += 1;
      continue;
    }

    result.checked += 1;
    if (next.health !== "HEALTHY") result.disconnected += 1;
    if (await store(local, next, now, Boolean(remote))) result.changed += 1;
  }
  return result;
}

type Health = { health: AccountHealth; detail: string | null; tokenExpiresAt: Date | null };
type RemoteStatus = Pick<RemoteAccount, "status" | "tokenExpiresAt">;

function judge(local: SocialAccount, remote: RemoteStatus, now: Date): Health {
  let health = healthFromRemoteStatus(remote.status);
  const tokenExpiresAt = parseDate(remote.tokenExpiresAt) ?? local.tokenExpiresAt;
  if (health === "HEALTHY" && tokenExpiresAt && !SHORT_LIVED_TOKENS.has(String(local.platform)) && tokenExpiresAt.getTime() - now.getTime() < EXPIRING_SOON_MS) {
    health = tokenExpiresAt.getTime() < now.getTime() ? "RECONNECT" : "EXPIRING";
  }
  const status = remote.status ? remote.status.toLowerCase() : "connected";
  const detail =
    health === "HEALTHY"
      ? `Post for Me reports "${status}".`
      : health === "EXPIRING"
        ? `Access expires ${tokenExpiresAt?.toISOString().slice(0, 10)}. Reconnect before then.`
        : `Post for Me reports "${status}". Reconnect this account.`;
  return { health, detail, tokenExpiresAt };
}

/** Returns whether the health changed. The brand is told when it changed for the worse. */
async function store(local: SocialAccount, { health, detail, tokenExpiresAt }: Health, now: Date, seen: boolean) {
  await prisma.socialAccount.update({
    where: { id: local.id },
    data: {
      health,
      healthDetail: detail,
      tokenExpiresAt,
      healthCheckedAt: now,
      ...(health === "DISCONNECTED" && !local.disconnectedAt ? { disconnectedAt: now } : {}),
      ...(health === "HEALTHY" && local.disconnectedAt && seen ? { disconnectedAt: null } : {}),
    },
  });
  if (health === local.health) return false;
  if (health !== "HEALTHY") await notifyHealthChange(local.workspaceId, local.platform, local.username, health, tokenExpiresAt);
  return true;
}

/** Post for Me's webhook reported one account's status: treat it exactly like a check that found it. */
export async function recordRemoteStatus(postformeAccountId: string, remote: RemoteStatus) {
  const locals = await prisma.socialAccount.findMany({ where: { postformeAccountId, workspaceId: { not: DIVI_MOOD_WORKSPACE_ID }, ...CHECKED } });
  for (const local of locals) await store(local, judge(local, remote, new Date()), new Date(), true);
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
