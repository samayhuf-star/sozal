"use server";

import { revalidatePath } from "next/cache";

import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { entitlementsFor } from "@/lib/entitlements";
import { platformById, platformFromApi, type PlatformId } from "@/lib/platforms";
import { postForMe } from "@/lib/postforme";

async function adminContext() {
  const user = await requireUser();
  const { current } = await resolveWorkspace(user.id);
  if (!current || !hasRole(current.role, "ADMIN")) return { error: "Only an admin can manage accounts." as const };
  return { current };
}

export async function connectAccount(input: { platform: PlatformId; username?: string; displayName?: string }) {
  const context = await adminContext();
  if ("error" in context) return { ok: false as const, error: context.error };
  const workspace = context.current.workspace;
  const platform = platformById(input.platform);
  if (!platform) return { ok: false as const, error: "Choose a network." };

  const entitlements = entitlementsFor(workspace.billingAccount);
  if (!entitlements.active) return { ok: false as const, error: "Your trial has ended. Choose a plan to connect accounts." };
  const connected = await prisma.socialAccount.count({
    where: { workspaceId: workspace.id, health: { not: "DISCONNECTED" } },
  });
  if (connected >= entitlements.accountsPerWorkspace) {
    return { ok: false as const, error: `This brand can connect ${entitlements.accountsPerWorkspace} accounts.` };
  }

  const adapter = postForMe();
  if (adapter.mode === "live") {
    const { url } = await adapter.createAuthUrl({ platform: platform.api, externalId: workspace.id });
    return { ok: true as const, url };
  }

  const username = (input.username ?? "").replace(/^@/, "").trim();
  const displayName = (input.displayName ?? "").trim() || username;
  if (username.length < 2) return { ok: false as const, error: "Enter a username." };
  const account = await prisma.socialAccount.create({
    data: {
      workspaceId: workspace.id,
      platform: platform.id,
      displayName,
      username,
      health: "HEALTHY",
      postformeAccountId: `mock_${crypto.randomUUID()}`,
    },
  });
  revalidatePath("/dashboard/accounts");
  return { ok: true as const, accountId: account.id };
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

  if (postForMe().mode === "live") {
    const { url } = await postForMe().createAuthUrl({
      platform: platform.api,
      externalId: context.current.workspace.id,
    });
    return { ok: true as const, url };
  }

  await prisma.socialAccount.update({
    where: { id: account.id },
    data: { health: "HEALTHY", disconnectedAt: null, healthDetail: null, connectedAt: new Date() },
  });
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
          health: "HEALTHY",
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
          health: "HEALTHY",
        },
      });
    }
    imported += 1;
  }
  revalidatePath("/dashboard/accounts");
  return { ok: true as const, imported };
}
