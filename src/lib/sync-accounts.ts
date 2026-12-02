import "server-only";

import { healthFromRemoteStatus, syncedHealthDetail } from "@/lib/account-health";
import { prisma } from "@/lib/db";
import { entitlementsFor } from "@/lib/entitlements";
import { platformFromApi, type PlatformId } from "@/lib/platforms";
import { postForMe } from "@/lib/postforme";
import type { RemoteAccount } from "@/lib/postforme/types";

/** Divi mood — never move, disconnect, or rewrite accounts on this workspace. */
export const DIVI_MOOD_WORKSPACE_ID = "cmwxy6w4b0009qb3rq7lywh1u";

function isDiviMood(workspaceId: string | null | undefined) {
  return workspaceId === DIVI_MOOD_WORKSPACE_ID;
}

async function findWorkspaceByExternalId(externalId: string) {
  return prisma.workspace.findFirst({
    where: { OR: [{ id: externalId }, { postformeExternalId: externalId }] },
    include: { billingAccount: { include: { owner: { select: { email: true } } } } },
  });
}

/**
 * True when Post for Me returned a list that shares no account with Sozal's
 * records, which means the API key belongs to another Post for Me project.
 * Removing accounts then would wrongly disconnect every brand.
 */
async function listLooksLikeOtherProject(accounts: RemoteAccount[]) {
  const known = await prisma.socialAccount.findMany({
    where: { postformeAccountId: { not: null } },
    select: { postformeAccountId: true },
  });
  const knownIds = known
    .map((row) => row.postformeAccountId)
    .filter((id): id is string => typeof id === "string" && !id.startsWith("mock_"));
  if (!knownIds.length) return false;
  const remoteIds = new Set(accounts.map((account) => account.id));
  const overlap = knownIds.some((id) => remoteIds.has(id));
  if (!overlap) {
    console.error("[sozal] Post for Me returned no known accounts; skipping removals", {
      remote: accounts.length,
      known: knownIds.length,
    });
  }
  return !overlap;
}

async function upsertLocalAccount(targetWorkspaceId: string, remote: RemoteAccount) {
  if (isDiviMood(targetWorkspaceId) || isDiviMood(remote.externalId)) return "skipped" as const;
  const platform = platformFromApi(remote.platform);
  if (!platform) return "skipped" as const;
  const health = healthFromRemoteStatus(remote.status);
  const rows = await prisma.socialAccount.findMany({ where: { postformeAccountId: remote.id } });
  if (rows.some((row) => isDiviMood(row.workspaceId))) return "skipped" as const;

  const data = {
    platform: platform.id as PlatformId,
    displayName: remote.displayName,
    username: remote.username,
    avatarUrl: remote.avatarUrl,
    health,
    healthDetail: remote.status,
    disconnectedAt: health === "DISCONNECTED" ? new Date() : null,
  };

  const inTarget = rows.find((row) => row.workspaceId === targetWorkspaceId);
  if (inTarget) {
    await prisma.socialAccount.update({
      where: { id: inTarget.id },
      data: { ...data, healthDetail: syncedHealthDetail(inTarget.healthDetail, health, remote.status) },
    });
    for (const extra of rows.filter((row) => row.id !== inTarget.id && !isDiviMood(row.workspaceId))) {
      if (extra.health === "DISCONNECTED") continue;
      await prisma.socialAccount.update({
        where: { id: extra.id },
        data: { health: "DISCONNECTED", disconnectedAt: extra.disconnectedAt ?? new Date(), healthDetail: "Moved to another brand." },
      });
    }
    return "updated" as const;
  }

  if (rows.length) {
    const [primary, ...extras] = rows.filter((row) => !isDiviMood(row.workspaceId));
    if (!primary) return "skipped" as const;
    await prisma.socialAccount.update({
      where: { id: primary.id },
      data: {
        ...data,
        healthDetail: syncedHealthDetail(primary.healthDetail, health, remote.status),
        workspaceId: targetWorkspaceId,
      },
    });
    for (const extra of extras) {
      if (extra.health === "DISCONNECTED") continue;
      await prisma.socialAccount.update({
        where: { id: extra.id },
        data: { health: "DISCONNECTED", disconnectedAt: extra.disconnectedAt ?? new Date(), healthDetail: "Moved to another brand." },
      });
    }
    return "moved" as const;
  }

  if (health === "DISCONNECTED") return "skipped" as const;
  const workspace = await prisma.workspace.findUnique({
    where: { id: targetWorkspaceId },
    include: { billingAccount: { include: { owner: { select: { email: true } } } } },
  });
  if (!workspace) return "skipped" as const;
  const entitlements = entitlementsFor(workspace.billingAccount, workspace.billingAccount.owner?.email);
  const connected = await prisma.socialAccount.count({
    where: { workspaceId: targetWorkspaceId, health: { not: "DISCONNECTED" } },
  });
  if (connected >= entitlements.accountsPerWorkspace) return "capped" as const;
  await prisma.socialAccount.create({
    data: {
      workspaceId: targetWorkspaceId,
      postformeAccountId: remote.id,
      ...data,
    },
  });
  return "created" as const;
}

async function markDisconnected(postformeAccountId: string, detail: string) {
  const rows = await prisma.socialAccount.findMany({
    where: { postformeAccountId, health: { not: "DISCONNECTED" } },
  });
  let count = 0;
  for (const row of rows) {
    if (isDiviMood(row.workspaceId)) continue;
    await prisma.socialAccount.update({
      where: { id: row.id },
      data: { health: "DISCONNECTED", disconnectedAt: row.disconnectedAt ?? new Date(), healthDetail: detail },
    });
    count += 1;
  }
  return count;
}

export async function syncWorkspaceAccounts(workspaceId: string) {
  const adapter = postForMe();
  if (adapter.mode !== "live") return { synced: 0, live: false as const };
  if (isDiviMood(workspaceId)) return { synced: 0, live: true as const };

  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    include: { billingAccount: { include: { owner: { select: { email: true } } } } },
  });
  if (!workspace) return { synced: 0, live: true as const };

  const { accounts, complete } = await adapter.listAccounts();
  const seen = new Set<string>();
  let synced = 0;

  for (const remote of accounts) {
    if (isDiviMood(remote.externalId)) continue;
    const health = healthFromRemoteStatus(remote.status);
    // Only attach accounts that Post for Me already maps to this brand.
    // An empty external_id must not be claimed by whichever brand page is open.
    if (remote.externalId === workspaceId || remote.externalId === workspace.postformeExternalId) {
      const result = await upsertLocalAccount(workspaceId, remote);
      if (result !== "skipped" && result !== "capped") synced += 1;
      seen.add(remote.id);
      continue;
    }
    if (remote.externalId) {
      const target = await findWorkspaceByExternalId(remote.externalId);
      if (target && !isDiviMood(target.id)) {
        const locals = await prisma.socialAccount.findMany({
          where: { workspaceId, postformeAccountId: remote.id, health: { not: "DISCONNECTED" } },
        });
        if (locals.length) {
          const result = await upsertLocalAccount(target.id, remote);
          if (result === "moved" || result === "updated") synced += 1;
        }
      }
    } else if (health === "DISCONNECTED") {
      synced += await markDisconnected(remote.id, remote.status ?? "Disconnected");
    }
    seen.add(remote.id);
  }

  if (complete && !(await listLooksLikeOtherProject(accounts))) {
    const locals = await prisma.socialAccount.findMany({
      where: { workspaceId, postformeAccountId: { not: null }, health: { not: "DISCONNECTED" } },
    });
    for (const local of locals) {
      if (!local.postformeAccountId || seen.has(local.postformeAccountId) || local.postformeAccountId.startsWith("mock_")) continue;
      await prisma.socialAccount.update({
        where: { id: local.id },
        data: { health: "DISCONNECTED", disconnectedAt: local.disconnectedAt ?? new Date(), healthDetail: "Removed from Post for Me." },
      });
      synced += 1;
    }
  }

  return { synced, live: true as const };
}

export async function reconcileSocialAccounts() {
  const adapter = postForMe();
  if (adapter.mode !== "live") return { ok: false as const, error: "Post for Me is not live.", brands: [] };

  const { accounts, complete } = await adapter.listAccounts();
  const workspaces = await prisma.workspace.findMany({
    select: { id: true, name: true, postformeExternalId: true },
    orderBy: { createdAt: "asc" },
  });
  const byExternal = new Map<string, { id: string; name: string }>();
  for (const workspace of workspaces) {
    if (isDiviMood(workspace.id) || isDiviMood(workspace.postformeExternalId)) continue;
    byExternal.set(workspace.id, workspace);
    if (workspace.postformeExternalId) byExternal.set(workspace.postformeExternalId, workspace);
  }

  const counts = { created: 0, moved: 0, updated: 0, disconnected: 0, skipped: 0, capped: 0 };
  const seen = new Set<string>();

  for (const remote of accounts) {
    if (isDiviMood(remote.externalId)) {
      counts.skipped += 1;
      continue;
    }
    const health = healthFromRemoteStatus(remote.status);
    const target = remote.externalId ? byExternal.get(remote.externalId) : undefined;
    if (target && health !== "DISCONNECTED") {
      const result = await upsertLocalAccount(target.id, remote);
      if (result === "created") counts.created += 1;
      else if (result === "moved") counts.moved += 1;
      else if (result === "updated") counts.updated += 1;
      else if (result === "capped") counts.capped += 1;
      else counts.skipped += 1;
      seen.add(remote.id);
      continue;
    }
    counts.disconnected += await markDisconnected(remote.id, remote.status ?? "Disconnected");
    seen.add(remote.id);
  }

  if (complete && !(await listLooksLikeOtherProject(accounts))) {
    const locals = await prisma.socialAccount.findMany({
      where: { postformeAccountId: { not: null }, health: { not: "DISCONNECTED" }, workspaceId: { not: DIVI_MOOD_WORKSPACE_ID } },
    });
    for (const local of locals) {
      if (!local.postformeAccountId || seen.has(local.postformeAccountId) || local.postformeAccountId.startsWith("mock_")) continue;
      counts.disconnected += await markDisconnected(local.postformeAccountId, "Removed from Post for Me.");
    }
  }

  const rows = await prisma.socialAccount.findMany({
    where: { health: { not: "DISCONNECTED" }, workspaceId: { not: DIVI_MOOD_WORKSPACE_ID } },
    select: { workspaceId: true, platform: true, username: true, displayName: true, postformeAccountId: true, health: true },
    orderBy: [{ platform: "asc" }, { username: "asc" }],
  });
  const brands = workspaces
    .filter((workspace) => !isDiviMood(workspace.id))
    .map((workspace) => ({
      id: workspace.id,
      name: workspace.name,
      accounts: rows
        .filter((row) => row.workspaceId === workspace.id)
        .map((row) => ({
          platform: row.platform,
          username: row.username,
          displayName: row.displayName,
          postformeAccountId: row.postformeAccountId,
          health: row.health,
        })),
    }));

  return { ok: true as const, complete, counts, brands };
}
