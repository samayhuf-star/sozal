"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";

import { healthFromRemoteStatus, REMOVED_BY_YOU, syncedHealthDetail } from "@/lib/account-health";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { BRAND_RETURN_COOKIE, CHANNEL_RETURN_COOKIE } from "@/lib/brand-return";
import { appUrl } from "@/lib/env";
import { isReminderPlatform, platformById, platformFromApi, type PlatformId } from "@/lib/platforms";
import { postForMe, PostForMeError } from "@/lib/postforme";
import type { PostForMePlatformData } from "@/lib/postforme/types";
import { DIVI_MOOD_WORKSPACE_ID, syncWorkspaceAccounts } from "@/lib/sync-accounts";

/** Admin rights on the selected brand, or on `workspaceId` when a brand editor passes one explicitly. */
async function adminContext(workspaceId?: string) {
  const user = await requireUser();
  const { current: selected, memberships } = await resolveWorkspace(user.id);
  const current = workspaceId ? memberships.find((member) => member.workspaceId === workspaceId) : selected;
  if (!current || !hasRole(current.role, "ADMIN")) return { error: "Only an admin can manage accounts." as const };
  return { current, memberships, user };
}

async function rememberReturnBrand(workspaceId: string | undefined, returnTo?: "channel") {
  const jar = await cookies();
  if (returnTo === "channel") {
    // Started from My Channels: come back there, not to a brand editor.
    jar.set(CHANNEL_RETURN_COOKIE, "1", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/dashboard", maxAge: 15 * 60 });
    if (jar.get(BRAND_RETURN_COOKIE)) jar.delete(BRAND_RETURN_COOKIE);
    return;
  }
  if (jar.get(CHANNEL_RETURN_COOKIE)) jar.delete(CHANNEL_RETURN_COOKIE);
  if (workspaceId) {
    jar.set(BRAND_RETURN_COOKIE, workspaceId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/dashboard", maxAge: 15 * 60 });
  } else if (jar.get(BRAND_RETURN_COOKIE)) {
    jar.delete(BRAND_RETURN_COOKIE);
  }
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

/** Bluesky has no login page: Post for Me signs in with the handle and an app password. */
function blueskyData(input?: { handle?: string; appPassword?: string }) {
  const handle = (input?.handle ?? "").trim().replace(/^@+/, "").toLowerCase();
  const appPassword = (input?.appPassword ?? "").trim();
  if (!handle || !appPassword) return { error: "Enter your Bluesky handle and an app password." as const };
  if (!/^[a-z0-9][a-z0-9.-]*\.[a-z0-9.-]+$/.test(handle)) {
    return { error: "Enter the full handle, like name.bsky.social." as const };
  }
  if (!/^[a-z0-9]{4}(-[a-z0-9]{4}){3}$/i.test(appPassword)) {
    return { error: "Use an app password from Bluesky (four groups of four, like abcd-efgh-ijkl-mnop), not your login password." as const };
  }
  return { data: { bluesky: { handle, app_password: appPassword } } };
}

export async function connectAccount(input: {
  platform: PlatformId;
  bluesky?: { handle?: string; appPassword?: string };
  /** "+ Add another account": the brand already has one on this network, so keep it and attach a second login. */
  addAnother?: boolean;
  /** Quora only: the profile name for the extra reminder account. */
  reminderName?: string;
  /** Connect to this brand (from the brand editor) instead of the brand selected in the header. */
  workspaceId?: string;
  /** "channel": return to My Channels after the sign-in. */
  returnTo?: "channel";
}) {
  const context = await adminContext(input.workspaceId);
  if ("error" in context) return { ok: false as const, error: context.error };
  const workspace = context.current.workspace;
  const platform = platformById(input.platform);
  if (!platform) return { ok: false as const, error: "Choose a network." };

  // Quora has no login to connect: add a reminder account that emails each post when it's due.
  if (isReminderPlatform(platform.id)) return addReminderAccount(context, platform.id, input.addAnother ? input.reminderName : undefined, Boolean(input.addAnother));

  const adapter = postForMe();
  if (adapter.mode !== "live") return { ok: false as const, soon: true as const };

  let platformData: PostForMePlatformData | undefined;
  if (platform.api === "bluesky") {
    const bluesky = blueskyData(input.bluesky);
    if ("error" in bluesky) return { ok: false as const, needsBluesky: true as const, error: bluesky.error };
    platformData = bluesky.data;
  }

  try {
    const { url } = await adapter.createAuthUrl({
      platform: platform.api,
      externalId: workspace.id,
      redirectUrl: `${appUrl()}/dashboard/accounts/callback`,
      platformData,
      // A second account on the same network needs the network's own login screen,
      // otherwise the browser's signed-in account is silently picked again.
      forceReauth: input.addAnother ? true : undefined,
    });
    await rememberReturnBrand(input.workspaceId, input.returnTo);
    return { ok: true as const, url };
  } catch (error) {
    if (platform.api === "bluesky" && error instanceof PostForMeError && error.status >= 400 && error.status < 500 && error.status !== 404) {
      console.error("[sozal] Post for Me Bluesky connect refused", { status: error.status });
      return { ok: false as const, needsBluesky: true as const, error: "Bluesky did not accept that handle and app password. Check both and try again." };
    }
    return connectFailure(platform.api, error);
  }
}

function brandHandle(name: string) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug || "brand";
}

async function addReminderAccount(
  context: Exclude<Awaited<ReturnType<typeof adminContext>>, { error: string }>,
  platformId: PlatformId,
  name?: string,
  addAnother = false,
) {
  const workspace = context.current.workspace;
  const label = (name ?? "").trim().slice(0, 60);
  const existingAll = await prisma.socialAccount.findMany({
    where: { workspaceId: workspace.id, platform: platformId, postformeAccountId: null },
    orderBy: { createdAt: "asc" },
  });
  const active = existingAll.filter((row) => row.health !== "DISCONNECTED");

  const data = {
    health: "HEALTHY" as const,
    healthDetail: "Reminders by email",
    disconnectedAt: null,
    connectedAt: new Date(),
  };

  if (addAnother) {
    if (!label) return { ok: false as const, needsReminderName: true as const, error: "Enter a name for this Quora profile." };
    const username = brandHandle(label);
    const same = existingAll.find((row) => row.username === username);
    if (same && same.health !== "DISCONNECTED") {
      return { ok: false as const, error: `A Quora account named ${username} is already on for this brand.` };
    }
    if (same) {
      await prisma.socialAccount.update({ where: { id: same.id }, data: { ...data, displayName: label } });
    } else {
      await prisma.socialAccount.create({
        data: { workspaceId: workspace.id, platform: platformId, postformeAccountId: null, displayName: label, username, ...data },
      });
    }
    revalidatePath("/dashboard/accounts");
    revalidatePath("/dashboard/brands");
    return { ok: true as const, message: `Quora (${label}) added. Pick it in a new post and Sozal emails you the text when it's due.` };
  }

  if (active.length) {
    return { ok: true as const, message: "Quora is already on. Pick it in a new post and Sozal emails you the text when it's due." };
  }
  const existing = existingAll[0];
  if (existing) {
    await prisma.socialAccount.update({ where: { id: existing.id }, data });
  } else {
    await prisma.socialAccount.create({
      data: {
        workspaceId: workspace.id,
        platform: platformId,
        postformeAccountId: null,
        displayName: workspace.name,
        username: brandHandle(workspace.name),
        ...data,
      },
    });
  }
  revalidatePath("/dashboard/accounts");
  revalidatePath("/dashboard/brands");
  return { ok: true as const, message: "Quora is on. Pick it in a new post and Sozal emails you the text when it's due." };
}

export async function disconnectAccount(accountId: string, workspaceId?: string) {
  const context = await adminContext(workspaceId);
  if ("error" in context) return { ok: false as const, error: context.error };
  const account = await prisma.socialAccount.findFirst({
    where: { id: accountId, workspaceId: context.current.workspaceId },
  });
  if (!account) return { ok: false as const, error: "Account not found." };
  if (account.postformeAccountId && postForMe().mode === "live") {
    try {
      await postForMe().disconnectAccount(account.postformeAccountId);
    } catch (error) {
      console.error("[sozal] disconnect", account.id, error instanceof Error ? error.message : error);
      return { ok: false as const, error: "Post for Me didn't accept the disconnect. Try again in a minute." };
    }
  }
  await prisma.socialAccount.update({
    where: { id: account.id },
    data: { health: "DISCONNECTED", disconnectedAt: new Date(), healthDetail: "Disconnected" },
  });
  revalidatePath("/dashboard/accounts");
  revalidatePath("/dashboard/brands");
  return { ok: true as const };
}

export async function reconnectAccount(accountId: string, workspaceId?: string) {
  const context = await adminContext(workspaceId);
  if ("error" in context) return { ok: false as const, error: context.error };
  const account = await prisma.socialAccount.findFirst({
    where: { id: accountId, workspaceId: context.current.workspaceId },
  });
  if (!account) return { ok: false as const, error: "Account not found." };
  const platform = platformById(account.platform);
  if (!platform) return { ok: false as const, error: "Unknown network." };
  if (isReminderPlatform(platform.id)) {
    // Turn back on this specific reminder account, not whichever Quora account came first.
    await prisma.socialAccount.update({
      where: { id: account.id },
      data: { health: "HEALTHY", healthDetail: "Reminders by email", disconnectedAt: null, connectedAt: new Date() },
    });
    revalidatePath("/dashboard/accounts");
    revalidatePath("/dashboard/brands");
    return { ok: true as const, message: "Quora is back on." };
  }
  // Bluesky reconnects with a fresh handle and app password, so the page asks for them again.
  if (platform.api === "bluesky") return { ok: false as const, needsBluesky: true as const };

  if (postForMe().mode !== "live") return { ok: false as const, soon: true as const };

  try {
    const { url } = await postForMe().createAuthUrl({
      platform: platform.api,
      externalId: context.current.workspace.id,
      redirectUrl: `${appUrl()}/dashboard/accounts/callback`,
      forceReauth: true,
    });
    await rememberReturnBrand(workspaceId);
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

export async function importLiveAccounts(accountIds: string[], options?: { revalidate?: boolean }) {
  const context = await adminContext();
  if ("error" in context) return { ok: false as const, error: context.error };
  if (postForMe().mode !== "live") return { ok: true as const, imported: 0 };
  const fallbackWorkspace = context.current.workspace;
  const adapter = postForMe();
  const ids = accountIds.map((id) => id.trim()).filter(Boolean);
  let imported = 0;
  for (const id of ids) {
    const remote = await adapter.getAccount(id);
    if (!remote) continue;
    const platform = platformFromApi(remote.platform);
    if (!platform) continue;
    if (remote.externalId === DIVI_MOOD_WORKSPACE_ID) continue;

    let targetWorkspaceId = fallbackWorkspace.id;
    if (remote.externalId) {
      // Honor the brand already stored on the Post for Me account. Never overwrite it
      // with whichever workspace happens to be selected when the callback lands.
      const target = await prisma.workspace.findFirst({
        where: { OR: [{ id: remote.externalId }, { postformeExternalId: remote.externalId }] },
      });
      if (!target || target.id === DIVI_MOOD_WORKSPACE_ID) continue;
      const membership = context.memberships.find((member) => member.workspaceId === target.id);
      if (!membership || !hasRole(membership.role, "ADMIN")) continue;
      targetWorkspaceId = target.id;
    } else {
      await adapter.updateExternalId(id, fallbackWorkspace.id).catch(() => undefined);
      targetWorkspaceId = fallbackWorkspace.id;
    }

    const health = healthFromRemoteStatus(remote.status);
    const data = {
      displayName: remote.displayName,
      username: remote.username,
      avatarUrl: remote.avatarUrl,
      health,
      healthDetail: remote.status,
      disconnectedAt: health === "DISCONNECTED" ? new Date() : null,
    };
    const existing = await prisma.socialAccount.findFirst({
      where: { postformeAccountId: id, workspaceId: { not: DIVI_MOOD_WORKSPACE_ID } },
    });
    if (existing) {
      await prisma.socialAccount.update({
        where: { id: existing.id },
        data: {
          ...data,
          healthDetail: syncedHealthDetail(existing.healthDetail, health, remote.status),
          workspaceId: targetWorkspaceId,
          platform: platform.id,
        },
      });
    } else {
      await prisma.socialAccount.create({
        data: {
          workspaceId: targetWorkspaceId,
          platform: platform.id,
          postformeAccountId: id,
          ...data,
        },
      });
    }
    imported += 1;
  }
  if (options?.revalidate !== false) {
    revalidatePath("/dashboard/accounts");
    revalidatePath("/dashboard/brands");
  }
  return { ok: true as const, imported };
}

/** Hides an already disconnected account from this brand's Accounts page. Reconnecting brings it back. */
export async function removeAccount(accountId: string) {
  const context = await adminContext();
  if ("error" in context) return { ok: false as const, error: context.error };
  const account = await prisma.socialAccount.findFirst({
    where: { id: accountId, workspaceId: context.current.workspaceId },
  });
  if (!account) return { ok: false as const, error: "Account not found." };
  if (account.health !== "DISCONNECTED") return { ok: false as const, error: "Disconnect it first." };
  await prisma.socialAccount.update({ where: { id: account.id }, data: { healthDetail: REMOVED_BY_YOU } });
  revalidatePath("/dashboard/accounts");
  revalidatePath("/dashboard/brands");
  return { ok: true as const };
}

/**
 * After Facebook or LinkedIn connects, the admin picks which accounts this brand keeps.
 * Accounts left unticked are disconnected in Post for Me and hidden from Accounts.
 */
export async function keepPickedAccounts(input: { platform: "FACEBOOK" | "LINKEDIN"; keep: string[]; remove: string[] }) {
  if (input.platform !== "FACEBOOK" && input.platform !== "LINKEDIN") return { ok: false as const, error: "Not supported." };
  const context = await adminContext();
  if ("error" in context) return { ok: false as const, error: context.error };
  const keep = new Set(input.keep);
  if (keep.size === 0) return { ok: false as const, error: "Tick at least one page to keep." };
  const removeIds = input.remove.filter((id) => !keep.has(id));
  if (removeIds.length === 0) {
    revalidatePath("/dashboard/accounts");
    return { ok: true as const, removed: 0 };
  }
  const accounts = await prisma.socialAccount.findMany({
    where: { id: { in: removeIds }, workspaceId: context.current.workspaceId, platform: input.platform },
  });
  const live = postForMe().mode === "live";
  let removed = 0;
  for (const account of accounts) {
    if (live && account.postformeAccountId) {
      try {
        await postForMe().disconnectAccount(account.postformeAccountId);
      } catch (error) {
        console.error("[sozal] Post for Me disconnect failed", {
          status: error instanceof PostForMeError ? error.status : undefined,
        });
        continue;
      }
    }
    await prisma.socialAccount.update({
      where: { id: account.id },
      data: { health: "DISCONNECTED", disconnectedAt: new Date(), healthDetail: REMOVED_BY_YOU },
    });
    removed += 1;
  }
  revalidatePath("/dashboard/accounts");
  revalidatePath("/dashboard/brands");
  if (removed < accounts.length) {
    return { ok: false as const, error: `${accounts.length - removed} account(s) could not be removed. Try again.` };
  }
  return { ok: true as const, removed };
}
