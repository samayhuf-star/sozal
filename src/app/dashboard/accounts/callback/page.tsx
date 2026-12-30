import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { loginWorksAgain } from "@/lib/account-login";
import { importLiveAccounts } from "@/actions/accounts";
import { BRAND_RETURN_COOKIE, CHANNEL_RETURN_COOKIE } from "@/lib/brand-return";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export default async function AccountCallbackPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  // A connect started from a brand editor returns to that brand's editor instead of the Accounts page.
  const returnBrand = await returnBrandId();
  // A connect started from My Channels returns to My Channels.
  const returnChannel = (await cookies()).get(CHANNEL_RETURN_COOKIE)?.value === "1";
  const back = (query: string) =>
    returnChannel ? `/dashboard/channel${query ? `?${query}` : ""}` : returnBrand ? `/dashboard/brands?edit=${returnBrand}${query ? `&${query}` : ""}` : `/dashboard/accounts${query ? `?${query}` : ""}`;
  const params = flatten(raw);
  const provider = first(params.provider, params.platform, params.network);
  const error = first(params.error, params.error_description, params.errorDescription);
  const isSuccess = first(params.isSuccess, params.is_success);
  const failedIds = first(params.failedAccountIds, params.failed_account_ids);
  const idList = first(params.accountIds, params.account_ids);
  const ids = (idList ?? "").split(",").map((id) => id.trim()).filter(Boolean);

  console.error("[sozal] Post for Me callback", {
    isSuccess: isSuccess ?? null,
    provider: provider ?? null,
    error: error ? error.slice(0, 200) : null,
    failedAccountCount: failedIds ? failedIds.split(",").filter(Boolean).length : 0,
    accountIdCount: ids.length,
  });

  if (error || isSuccess === "false") {
    const query = new URLSearchParams({ connected: "failed" });
    const network = safeToken(provider);
    const reason = safeReason(error);
    if (network) query.set("network", network);
    if (reason) query.set("reason", reason);
    redirect(back(query.toString()));
  }

  // Accounts this brand already had before this sign-in. When a login brings back several pages,
  // these stay ticked in the picker so adding another account never drops one that is already here.
  let alreadyConnected: string[] = [];
  let alreadyHealthy: string[] = [];
  if (ids.length) {
    try {
      const rows = await prisma.socialAccount.findMany({
        where: { postformeAccountId: { in: ids }, health: { not: "DISCONNECTED" } },
        select: { postformeAccountId: true, health: true, loginFailedAt: true },
      });
      alreadyConnected = rows.map((row) => row.postformeAccountId).filter((id): id is string => Boolean(id));
      alreadyHealthy = rows.filter((row) => row.health === "HEALTHY" && !row.loginFailedAt).map((row) => row.postformeAccountId).filter((id): id is string => Boolean(id));
    } catch {
      alreadyConnected = [];
    }
  }

  if (ids.length) {
    try {
      await importLiveAccounts(ids, { revalidate: false });
      // A fresh sign-in: the old login failure no longer applies, and posts held for it can go.
      await loginWorksAgain({ postformeAccountId: { in: ids } });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "unknown";
      console.error("[sozal] Post for Me callback import failed", { error: message.slice(0, 200), accountIdCount: ids.length, provider: provider ?? null });
      const query = new URLSearchParams({ connected: "failed" });
      const network = safeToken(provider);
      if (network) query.set("network", network);
      query.set("reason", "The account could not be saved after sign-in.");
      redirect(back(query.toString()));
    }
  }
  // Facebook brings every page the login manages; LinkedIn brings the profile plus every company page.
  // Let the admin pick which ones this brand keeps.
  const network = safeToken(provider);
  if ((network === "facebook" || network === "linkedin") && ids.length > 1) {
    const query = new URLSearchParams({ pick: network, ids: ids.slice(0, 50).join(",") });
    if (alreadyConnected.length) query.set("prev", alreadyConnected.slice(0, 50).join(","));
    redirect(`/dashboard/accounts?${query.toString()}`);
  }
  // The network handed back only accounts that were already connected and working. Most networks silently
  // reuse whichever account the browser is signed in to, so say so instead of claiming something was added.
  if (ids.length && ids.every((id) => alreadyHealthy.includes(id))) {
    const query = new URLSearchParams({ added: "same" });
    if (network) query.set("network", network);
    redirect(back(query.toString()));
  }
  redirect(ids.length ? back("added=1") : back(""));
}

function flatten(raw: Record<string, string | string[] | undefined>) {
  const out: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(raw)) {
    out[key] = Array.isArray(value) ? value[0] : value;
  }
  return out;
}

function first(...values: Array<string | undefined>) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function safeToken(value: string | undefined) {
  if (!value) return undefined;
  const cleaned = value.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40);
  return cleaned || undefined;
}

function safeReason(value: string | undefined) {
  if (!value) return undefined;
  const cleaned = value.replace(/[<>\r\n]+/g, " ").replace(/https?:\/\/\S+/gi, "").trim().slice(0, 120);
  return cleaned || undefined;
}

async function returnBrandId() {
  const value = (await cookies()).get(BRAND_RETURN_COOKIE)?.value;
  if (!value || !/^[a-z0-9]{10,40}$/i.test(value)) return null;
  const user = await getCurrentUser();
  if (!user) return null;
  const member = await prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId: value, userId: user.id } }, select: { id: true } });
  return member ? value : null;
}
