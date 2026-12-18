"use server";

import { revalidatePath } from "next/cache";

import {
  clearIntegrationSecret,
  createAdminUser as createUserOp,
  createApiTokenOp,
  createCustomerWebhookOp,
  deleteAdminUser as deleteUserOp,
  deleteCustomerWebhookOp,
  revokeApiTokenOp,
  saveAppSettings,
  saveIntegrationSecret,
  sendUserInvite as sendInviteOp,
  setCustomerWebhookEnabled,
  setUserSuspendedOp,
  updateAdminUser as updateUserOp,
} from "@/lib/admin-ops";
import {
  adminCreateBrand,
  adminDeleteBrand,
  adminDeletePost,
  adminRemoveMember,
  adminRevokeSessions,
  adminSetMember,
  adminUpdateBrand,
  adminUpdatePost,
  adminUpdateUserExtras,
} from "@/lib/admin-brand-ops";
import { syncAnalytics } from "@/lib/analytics-sync";
import { requireUser, userIsAdmin } from "@/lib/auth";

async function requireAdmin() {
  const user = await requireUser();
  if (!userIsAdmin(user)) throw new Error("Not an admin.");
  return user;
}

function refreshAdmin() {
  revalidatePath("/admin");
  revalidatePath("/admin/users");
  revalidatePath("/admin/analytics");
  revalidatePath("/admin/settings");
  revalidatePath("/admin/integrations");
  revalidatePath("/admin/tokens");
  revalidatePath("/admin/audit");
  revalidatePath("/admin/workspaces", "layout");
  revalidatePath("/admin/users", "layout");
}

export async function setUserSuspended(userId: string, suspended: boolean) {
  const admin = await requireAdmin();
  const result = await setUserSuspendedOp({ userId, suspended, actorId: admin.id });
  refreshAdmin();
  return result;
}

export async function createAdminUser(input: { email: string; name?: string; role?: string; plan?: string }) {
  const admin = await requireAdmin();
  const result = await createUserOp({ ...input, actorId: admin.id });
  refreshAdmin();
  return result;
}

export async function updateAdminUser(input: {
  userId: string;
  name?: string;
  role?: string;
  plan?: string;
  suspended?: boolean;
}) {
  const admin = await requireAdmin();
  const result = await updateUserOp({ ...input, actorId: admin.id, actorUserId: admin.id, actorEmail: admin.email });
  refreshAdmin();
  return result;
}

export async function deleteAdminUser(input: { userId: string; confirmEmail: string }) {
  const admin = await requireAdmin();
  const result = await deleteUserOp({ ...input, actorId: admin.id, actorUserId: admin.id });
  refreshAdmin();
  return result;
}

export async function sendUserInvite(userId: string) {
  const admin = await requireAdmin();
  const result = await sendInviteOp({ userId, actorId: admin.id });
  refreshAdmin();
  return result;
}

export async function saveSettingsAction(formData: FormData) {
  const admin = await requireAdmin();
  const result = await saveAppSettings({
    trialDays: String(formData.get("trialDays") ?? ""),
    signupsEnabled: String(formData.get("signupsEnabled") ?? "false"),
    emailFrom: String(formData.get("emailFrom") ?? ""),
    appName: String(formData.get("appName") ?? ""),
    tagline: String(formData.get("tagline") ?? ""),
    actorId: admin.id,
  });
  refreshAdmin();
  return result;
}

export async function saveIntegrationAction(formData: FormData) {
  const admin = await requireAdmin();
  const result = await saveIntegrationSecret({
    key: String(formData.get("key") ?? ""),
    value: String(formData.get("value") ?? ""),
    actorId: admin.id,
  });
  refreshAdmin();
  return result;
}

export async function registerPostForMeWebhookAction() {
  const admin = await requireAdmin();
  const { registerPostForMeWebhook } = await import("@/lib/postforme/webhook-setup");
  const result = await registerPostForMeWebhook(admin.id);
  refreshAdmin();
  return result;
}

export async function clearIntegrationAction(key: string) {
  const admin = await requireAdmin();
  const result = await clearIntegrationSecret({ key, actorId: admin.id });
  refreshAdmin();
  return result;
}

export async function createWebhookAction(formData: FormData) {
  const admin = await requireAdmin();
  const events = String(formData.get("events") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const result = await createCustomerWebhookOp({
    workspaceId: String(formData.get("workspaceId") ?? ""),
    url: String(formData.get("url") ?? ""),
    events,
    actorId: admin.id,
  });
  refreshAdmin();
  return result;
}

export async function toggleWebhookAction(id: string, enabled: boolean) {
  const admin = await requireAdmin();
  const result = await setCustomerWebhookEnabled({ id, enabled, actorId: admin.id });
  refreshAdmin();
  return result;
}

export async function deleteWebhookAction(id: string) {
  const admin = await requireAdmin();
  const result = await deleteCustomerWebhookOp({ id, actorId: admin.id });
  refreshAdmin();
  return result;
}

export async function createApiTokenAction(formData: FormData) {
  const admin = await requireAdmin();
  const result = await createApiTokenOp({
    name: String(formData.get("name") ?? ""),
    scope: String(formData.get("scope") ?? ""),
    workspaceId: String(formData.get("workspaceId") ?? "") || undefined,
    actorId: admin.id,
  });
  refreshAdmin();
  return result;
}

export async function revokeApiTokenAction(id: string) {
  const admin = await requireAdmin();
  const result = await revokeApiTokenOp({ id, actorId: admin.id });
  refreshAdmin();
  return result;
}

// --- Superadmin: any brand, its members and posts; extra user fields ---

export async function adminCreateBrandAction(input: { name: string; ownerEmail: string; timezone?: string }) {
  const admin = await requireAdmin();
  const result = await adminCreateBrand({ ...input, actorId: admin.id });
  refreshAdmin();
  return result;
}

export async function adminUpdateBrandAction(input: {
  brandId: string;
  name?: string;
  slug?: string;
  timezone?: string;
  logo?: string | null;
  ownerEmail?: string;
  plan?: string;
  billingStatus?: string;
  trialEndsAt?: string | null;
}) {
  const admin = await requireAdmin();
  const result = await adminUpdateBrand({ ...input, actorId: admin.id });
  refreshAdmin();
  return result;
}

export async function adminDeleteBrandAction(input: { brandId: string; confirmName: string }) {
  const admin = await requireAdmin();
  const result = await adminDeleteBrand({ ...input, actorId: admin.id });
  refreshAdmin();
  return result;
}

export async function adminSetMemberAction(input: { brandId: string; email?: string; userId?: string; role: string }) {
  const admin = await requireAdmin();
  const result = await adminSetMember({ ...input, actorId: admin.id });
  refreshAdmin();
  return result;
}

export async function adminRemoveMemberAction(input: { brandId: string; userId: string }) {
  const admin = await requireAdmin();
  const result = await adminRemoveMember({ ...input, actorId: admin.id });
  refreshAdmin();
  return result;
}

export async function adminUpdatePostAction(input: { postId: string; title?: string | null; caption?: string }) {
  const admin = await requireAdmin();
  const result = await adminUpdatePost({ ...input, actorId: admin.id });
  refreshAdmin();
  return result;
}

export async function adminDeletePostAction(input: { postId: string; confirm: string }) {
  const admin = await requireAdmin();
  const result = await adminDeletePost({ ...input, actorId: admin.id });
  refreshAdmin();
  return result;
}

export async function adminDisconnectAccountAction(accountId: string) {
  const admin = await requireAdmin();
  const { prisma } = await import("@/lib/db");
  const { postForMe } = await import("@/lib/postforme");
  const { audit } = await import("@/lib/audit");
  const account = await prisma.socialAccount.findUnique({ where: { id: accountId } });
  if (!account) return { ok: false as const, error: "Account not found." };
  if (account.postformeAccountId && postForMe().mode === "live") {
    await postForMe().disconnectAccount(account.postformeAccountId);
  }
  await prisma.socialAccount.update({
    where: { id: account.id },
    data: { health: "DISCONNECTED", disconnectedAt: new Date(), healthDetail: "Disconnected by admin" },
  });
  await audit({ actorId: admin.id, action: "admin.account.disconnect", entityType: "social_account", entityId: account.id, metadata: { workspaceId: account.workspaceId } });
  refreshAdmin();
  return { ok: true as const };
}

export async function adminUpdateUserExtrasAction(input: { userId: string; email?: string; billingStatus?: string; trialEndsAt?: string | null }) {
  const admin = await requireAdmin();
  if (input.email && input.userId === admin.id && input.email.trim().toLowerCase() !== admin.email) {
    return { ok: false as const, error: "Change your own email from your profile, not the admin panel." };
  }
  const result = await adminUpdateUserExtras({ ...input, actorId: admin.id });
  refreshAdmin();
  return result;
}

export async function adminRevokeSessionsAction(userId: string) {
  const admin = await requireAdmin();
  if (userId === admin.id) return { ok: false as const, error: "That would sign you out. Use Sign out instead." };
  const result = await adminRevokeSessions({ userId, actorId: admin.id });
  refreshAdmin();
  return result;
}

export async function syncAnalyticsAction() {
  const admin = await requireAdmin();
  const result = await syncAnalytics();
  const { audit } = await import("@/lib/audit");
  await audit({ actorId: admin.id, action: "admin.analytics.sync", entityType: "analytics", metadata: { ...result } });
  refreshAdmin();
  if (result.skipped) return { ok: false as const, error: "Post for Me is in mock mode (POSTFORME_API_KEY not set), so there is nothing to sync." };
  return {
    ok: true as const,
    message: `Synced ${result.accounts} accounts: ${result.snapshots} follower snapshots, ${result.targets} posts updated${result.errors ? `, ${result.errors} errors` : ""}.`,
  };
}

export async function saveDailySummaryAction(input: { enabled: boolean; recipient: string }) {
  const admin = await requireAdmin();
  const { SUMMARY_SETTING_KEYS, isValidEmail } = await import("@/lib/daily-summary/format");
  const recipient = input.recipient.trim();
  if (!isValidEmail(recipient)) return { ok: false as const, error: "Enter a valid recipient email address." };
  const { prisma } = await import("@/lib/db");
  const save = (key: string, value: string) =>
    prisma.appSetting.upsert({ where: { key }, create: { key, value, updatedById: admin.id }, update: { value, updatedById: admin.id } });
  await save(SUMMARY_SETTING_KEYS.enabled, input.enabled ? "true" : "false");
  await save(SUMMARY_SETTING_KEYS.recipient, recipient);
  const { audit } = await import("@/lib/audit");
  await audit({ actorId: admin.id, action: "admin.dailySummary.save", entityType: "settings", metadata: { enabled: input.enabled, recipient } });
  refreshAdmin();
  return { ok: true as const, message: "Daily summary settings saved." };
}

/** Sends the summary now to the saved recipient (or the one typed in the form, if valid). */
export async function sendDailySummaryTestAction(input?: { recipient?: string }) {
  const admin = await requireAdmin();
  const { isValidEmail } = await import("@/lib/daily-summary/format");
  const { getSummarySettings, sendSummaryNow } = await import("@/lib/daily-summary/send");
  const typed = input?.recipient?.trim();
  if (typed && !isValidEmail(typed)) return { ok: false as const, error: "Enter a valid recipient email address." };
  const to = typed || (await getSummarySettings()).recipient;
  try {
    const result = await sendSummaryNow(to);
    const { audit } = await import("@/lib/audit");
    await audit({ actorId: admin.id, action: "admin.dailySummary.test", entityType: "settings", metadata: { to, delivered: result.delivered } });
    if (!result.delivered) return { ok: false as const, error: "No email provider is configured (RESEND_API_KEY is not set), so nothing was sent." };
    return { ok: true as const, message: `Test email sent to ${to} (${result.posts} posts in the last 24h, ${result.upcoming} upcoming).` };
  } catch (error) {
    return { ok: false as const, error: `Could not send the test email: ${error instanceof Error ? error.message.slice(0, 200) : "unknown error"}` };
  }
}
