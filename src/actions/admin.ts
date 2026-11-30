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
import { requireUser, userIsAdmin } from "@/lib/auth";

async function requireAdmin() {
  const user = await requireUser();
  if (!userIsAdmin(user)) throw new Error("Not an admin.");
  return user;
}

function refreshAdmin() {
  revalidatePath("/admin");
  revalidatePath("/admin/users");
  revalidatePath("/admin/settings");
  revalidatePath("/admin/integrations");
  revalidatePath("/admin/tokens");
  revalidatePath("/admin/audit");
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
