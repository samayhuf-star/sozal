"use server";

import { revalidatePath } from "next/cache";

import { healthFromRemoteStatus } from "@/lib/account-health";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { entitlementsFor } from "@/lib/entitlements";
import { appUrl } from "@/lib/env";
import { platformById, platformFromApi, type PlatformId } from "@/lib/platforms";
import { postForMe, PostForMeError } from "@/lib/postforme";
import { syncWorkspaceAccounts } from "@/lib/sync-accounts";

async function adminContext() {
  const user = await requireUser();
  const { current } = await resolveWorkspace(user.id);
  if (!current || !hasRole(current.role, "ADMIN")) return { error: "Only an admin can manage accounts." as const };
  return { current };
}

function platformDataFor(platformApi: string) {
  if (platformApi === "instagram") {
    return { instagram: { connection_type: "instagram" as const } };
  }
  return undefined;
}

function connectFailure(platform: string, error: unknown) {
  const status = error instanceof PostForMeError ? error.status : undefined;
  const body =
    error instanceof PostForMeError
      ? error.body
      : error instanceof Error
        ? error.message
        : "unknown";
  console.error("[sozal] Post for Me auth-url failed", { platform, status, body });
  if (status) {
    return { ok: false as const, error: `That network did not open (Post for Me ${status}). Try the card again.` };
  }
  return { ok: false as const, error: "That network did not open. Try the card again." };
}

export async function connectAccount(input: { platform: PlatformId }) {
  const context = await adminContext();
  if ("error" in context) return { ok: false as const, error: context.error };
  const workspace = context.current.workspace;
  const platform = platformById(input.platform);
  if (!platform) return { ok: false as const, error: "Choose a network." };

  const adapter = postForMe();
  if (adapter.mode !== "live") return { ok: false as const, soon: true as const };

  const entitlements = entitlementsFor(workspace.billingAccount, workspace.billingAccount.owner?.email);
  if (!entitlements.active) return { ok: false as const, error: "Your trial has ended. Choose a plan to connect accounts." };
  const connected = await prisma.socialAccount.count({
    where: { workspaceId: workspace.id, health: { not: "DISCONNECTED" } },
  });
  if (connected >= entitlements.accountsPerWorkspace) {
    return { ok: false as const, error: `This brand can connect ${entitlements.accountsPerWorkspace} accounts.` };
  }

  try {
    const { url } = await adapter.createAuthUrl({
      platform: platform.api,
      externalId: workspace.id,
      redirectUrl: `${appUrl()}/dashboard/accounts/callback`,
      platformData: platformDataFor(platform.api),
    });
    return { ok: true as const, url };
  } catch (error) {
    return connectFailure(platform.api, error);
  }
}

export async function disconnectAccount(accountId: string) {
  const context = await adminContext();
  if ("error" in context) return { ok: false as const, error: context.error };
  const account = await prisma.socialAccount.findFirst({
    where: { id: accountId, workspaceId: context.current.workspaceId },
  });
  if (!account) return { ok: false as const, error: "Account not found." };
  if (account.postformeAccountId && postForMe().mode === "live") {
    await postForMe().disconnectAccount(account.postformeAccountId);
  }
  await prisma.socialAccount.update({
    where: { id: account.id },
    data: { health: "DISCONNECTED", disconnectedAt: new Date(), healthDetail: "Disconnected" },
  });
  revalidatePath("/dashboard/accounts");
  return { ok: true as const };
}

export async function reconnectAccount(accountId: string) {
  const context = await adminContext();
  if ("error" in context) return { ok: false as const, error: context.error };
  const account = await prisma.socialAccount.findFirst({
    where: { id: accountId, workspaceId: context.current.workspaceId },
  });
  if (!account) return { ok: false as const, error: "Account not found." };
  const platform = platformById(account.platform);
  if (!platform) return { ok: false as const, error: "Unknown network." };

  if (postForMe().mode !== "live") return { ok: false as const, soon: true as const };

  try {
    const { url } = await postForMe().createAuthUrl({
      platform: platform.api,
      externalId: context.current.workspace.id,
      redirectUrl: `${appUrl()}/dashboard/accounts/callback`,
      forceReauth: true,
      platformData: platformDataFor(platform.api),
    });
    return { ok: true as const, url };
  } catch (error) {
    return connectFailure(platform.api, error);
  }
}

export async function refreshAccounts() {
  const context = await adminContext();
  if ("error" in context) return { ok: false as const, error: context.error };
  if (postForMe().mode !== "live") return { ok: false as const, soon: true as const };
  try {
    await syncWorkspaceAccounts(context.current.workspaceId);
  } catch {
    return { ok: false as const, error: "Status could not be refreshed. Try again." };
  }
  revalidatePath("/dashboard/accounts");
  return { ok: true as const };
}

export async function importLiveAccounts(accountIds: string[]) {
  const context = await adminContext();
  if ("error" in context) return { ok: false as const, error: context.error };
  if (postForMe().mode !== "live") return { ok: true as const, imported: 0 };
  const workspace = context.current.workspace;
  const adapter = postForMe();
  const ids = accountIds.map((id) => id.trim()).filter(Boolean);
  let imported = 0;
  for (const id of ids) {
    const remote = await adapter.getAccount(id);
    if (!remote) continue;
    if (remote.externalId && remote.externalId !== workspace.id) continue;
    await adapter.updateExternalId(id, workspace.id).catch(() => undefined);
    const platform = platformFromApi(remote.platform);
    if (!platform) continue;
    const existing = await prisma.socialAccount.findFirst({
      where: { workspaceId: workspace.id, postformeAccountId: id },
    });
    if (existing) {
      await prisma.socialAccount.update({
        where: { id: existing.id },
        data: {
          displayName: remote.displayName,
          username: remote.username,
          avatarUrl: remote.avatarUrl,
          health: healthFromRemoteStatus(remote.status),
          healthDetail: remote.status,
          disconnectedAt: null,
        },
      });
    } else {
      await prisma.socialAccount.create({
        data: {
          workspaceId: workspace.id,
          platform: platform.id,
          postformeAccountId: id,
          displayName: remote.displayName,
          username: remote.username,
          avatarUrl: remote.avatarUrl,
          health: healthFromRemoteStatus(remote.status),
          healthDetail: remote.status,
        },
      });
    }
    imported += 1;
  }
  revalidatePath("/dashboard/accounts");
  return { ok: true as const, imported };
}
