import "server-only";

import type { Prisma } from "@prisma/client";

import { accountProblem } from "@/lib/account-health";
import { chooseReplacement, isDisconnectedAccount } from "@/lib/account-replacement";
import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { appUrl } from "@/lib/env";
import { notifyWorkspace } from "@/lib/notifications";
import { platformById } from "@/lib/platforms";
import { HELD_PREFIX, isHeldReason } from "@/lib/publish-guard";

const HOUR = 60 * 60_000;
/** Owners of brands made by the internal API. Nobody reads these addresses. */
const INTERNAL_OWNER = /^internal-owner-\d+@/i;

/**
 * A network refused a post because of the account. Its next posts are held (see publishPost), and the brand hears about it
 * once: only the first refusal sends the notification and the email, later ones just restart the hold.
 */
export async function recordRefusedLogin(accountId: string, reason: string) {
  const data = { loginFailedAt: new Date(), loginFailedReason: reason.slice(0, 400) };
  const first = await prisma.socialAccount.updateMany({ where: { id: accountId, loginFailedAt: null }, data });
  if (first.count > 0) await tellBrand(accountId, reason);
  else await prisma.socialAccount.updateMany({ where: { id: accountId }, data });
}

/** The people who can reconnect an account: the brand's owners and admins, else the platform admins. */
async function whoCanFix(workspaceId: string) {
  const members = await prisma.workspaceMember.findMany({
    where: { workspaceId, role: { in: ["OWNER", "ADMIN"] }, user: { suspendedAt: null } },
    select: { user: { select: { email: true } } },
  });
  const emails = members.map((member) => member.user.email).filter((email) => !INTERNAL_OWNER.test(email));
  if (emails.length > 0) return [...new Set(emails)];
  const admins = await prisma.user.findMany({ where: { platformRole: "ADMIN", suspendedAt: null }, select: { email: true } });
  return admins.map((admin) => admin.email).filter((email) => !INTERNAL_OWNER.test(email));
}

/** Never throws: a failed email must not undo the result that caused it. */
async function tellBrand(accountId: string, reason: string) {
  try {
    const account = await prisma.socialAccount.findUnique({ where: { id: accountId }, include: { workspace: { select: { name: true } } } });
    if (!account) return;
    const waiting = await prisma.postTarget.count({ where: { socialAccountId: accountId, status: "SCHEDULED", post: { status: "SCHEDULED", dismissedAt: null } } });
    const name = `${platformById(account.platform)?.label ?? account.platform} @${account.username.replace(/^@/, "")}`;
    const locked = accountProblem(reason) === "locked";
    const title = locked ? `${name} is locked by the network` : `${name} needs reconnecting`;
    const body = [
      `${account.workspace.name}: the network refused a post.`,
      locked ? "Log in there and unlock the account, then press Retry on the held post." : "Reconnect the account in Sozal. Posts held in the last day then go out by themselves.",
      waiting > 0 ? `${waiting} more scheduled post${waiting === 1 ? " uses" : "s use"} it.` : "",
    ].filter(Boolean).join(" ");

    await notifyWorkspace(account.workspaceId, {
      kind: "TOKEN_EXPIRED",
      severity: "error",
      title,
      body,
      actionUrl: "/dashboard/accounts",
      actionLabel: locked ? "See account" : "Reconnect",
      dedupeKey: `login-refused:${accountId}`,
    });
    const url = `${appUrl()}/dashboard/accounts`;
    const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    for (const to of await whoCanFix(account.workspaceId)) {
      await sendEmail({ to, subject: title, text: `${body}\n\nAccounts: ${url}`, html: `<p>${esc(body)}</p><p><a href="${esc(url)}">Open Accounts</a></p>` }).catch((error) =>
        console.error("[sozal] login alert email", accountId, error instanceof Error ? error.message : error),
      );
    }
  } catch (error) {
    console.error("[sozal] login alert", accountId, error instanceof Error ? error.message : error);
  }
}

/** The account works again (reconnected, or a post went through): clear the problem and send what was held for it. */
export async function loginWorksAgain(where: Prisma.SocialAccountWhereInput) {
  const accounts = await prisma.socialAccount.findMany({ where });
  if (accounts.length === 0) return 0;
  const ids = accounts.map((account) => account.id);
  await prisma.socialAccount.updateMany({ where: { id: { in: ids } }, data: { loginFailedAt: null, loginFailedReason: null } });

  // Reconnecting can create a new row: posts held on the old one belong to it (publishPost moves them over).
  const brandAccounts = await prisma.socialAccount.findMany({ where: { workspaceId: { in: [...new Set(accounts.map((account) => account.workspaceId))] } } });
  const replaced = brandAccounts.filter((account) => isDisconnectedAccount(account) && ids.includes(chooseReplacement(account, brandAccounts)?.id ?? ""));
  return releaseHeldPosts([...ids, ...replaced.map((account) => account.id)]);
}

/**
 * Put held posts back in line; the due-post sweep sends them. Only posts due in the last 24 hours, so a reconnect never
 * releases a pile of old ones, and only when being held was all that went wrong: anything else waits for Retry.
 */
export async function releaseHeldPosts(accountIds: string[]) {
  const held = await prisma.postTarget.findMany({
    where: {
      socialAccountId: { in: accountIds },
      status: "FAILED",
      failureReason: { startsWith: HELD_PREFIX },
      post: { status: { in: ["FAILED", "PARTIAL"] }, dismissedAt: null, failureDismissedAt: null, scheduledAt: { gte: new Date(Date.now() - 24 * HOUR) } },
    },
    select: { postId: true },
  });
  let released = 0;
  for (const postId of new Set(held.map((target) => target.postId))) {
    const failed = await prisma.postTarget.findMany({ where: { postId, status: "FAILED" }, select: { failureReason: true } });
    if (!failed.every((target) => isHeldReason(target.failureReason))) continue;
    const claimed = await prisma.post.updateMany({
      where: { id: postId, status: { in: ["FAILED", "PARTIAL"] } },
      data: { status: "SCHEDULED", failureReason: null, postformePostId: null },
    });
    released += claimed.count;
  }
  return released;
}
