import "server-only";

import { randomBytes } from "crypto";
import type { PlanTier, PlatformRole, SubscriptionStatus } from "@prisma/client";

import { audit } from "@/lib/audit";
import { hashValue } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { appUrl } from "@/lib/env";
import { getAppName, getTrialDays, setSetting, SETTING_KEYS } from "@/lib/settings";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PLANS: PlanTier[] = ["TRIAL", "INDIVIDUAL", "AGENCY", "ENTERPRISE"];
const ROLES: PlatformRole[] = ["USER", "ADMIN"];

function cleanEmail(value: string) {
  return value.trim().toLowerCase();
}

function parseRole(value: string | undefined): PlatformRole | null {
  if (!value) return null;
  const role = value.trim().toUpperCase();
  return ROLES.includes(role as PlatformRole) ? (role as PlatformRole) : null;
}

function parsePlan(value: string | undefined): PlanTier | null {
  if (!value) return null;
  const plan = value.trim().toUpperCase();
  return PLANS.includes(plan as PlanTier) ? (plan as PlanTier) : null;
}

function billingForPlan(plan: PlanTier, trialDays: number) {
  if (plan === "TRIAL") {
    return {
      plan,
      status: "TRIALING" as SubscriptionStatus,
      trialEndsAt: new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000),
    };
  }
  return {
    plan,
    status: "ACTIVE" as SubscriptionStatus,
    trialEndsAt: null,
  };
}

async function serializeUser(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { billing: { select: { plan: true, status: true, trialEndsAt: true } } },
  });
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.platformRole,
    plan: user.billing?.plan ?? null,
    billingStatus: user.billing?.status ?? null,
    trialEndsAt: user.billing?.trialEndsAt ?? null,
    suspended: Boolean(user.suspendedAt),
    createdAt: user.createdAt,
  };
}

export async function createAdminUser(input: {
  email: string;
  name?: string;
  role?: string;
  plan?: string;
  actorId?: string | null;
}) {
  const email = cleanEmail(input.email);
  if (!EMAIL.test(email)) return { ok: false as const, error: "Enter a valid email." };
  const role = parseRole(input.role ?? "USER") ?? null;
  if (!role) return { ok: false as const, error: "Role must be USER or ADMIN." };
  const plan = parsePlan(input.plan ?? "TRIAL") ?? null;
  if (!plan) return { ok: false as const, error: "Choose a valid plan." };
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) return { ok: false as const, error: "A user with that email already exists." };

  const user = await prisma.user.create({
    data: { email, name: input.name?.trim() || null, platformRole: role },
  });
  const billing = billingForPlan(plan, await getTrialDays());
  await prisma.billingAccount.create({
    data: { ownerUserId: user.id, ...billing },
  });
  await audit({
    actorId: input.actorId ?? null,
    action: "user.create",
    entityType: "user",
    entityId: user.id,
    metadata: { email, role, plan },
  });
  return { ok: true as const, user: await serializeUser(user.id) };
}

export async function updateAdminUser(input: {
  userId: string;
  name?: string;
  role?: string;
  plan?: string;
  suspended?: boolean;
  actorId?: string | null;
  actorEmail?: string | null;
  actorUserId?: string | null;
}) {
  const target = await prisma.user.findUnique({ where: { id: input.userId }, include: { billing: true } });
  if (!target) return { ok: false as const, error: "User not found." };

  if (input.role !== undefined) {
    const role = parseRole(input.role);
    if (!role) return { ok: false as const, error: "Role must be USER or ADMIN." };
    if (role !== "ADMIN" && input.actorUserId === target.id) {
      return { ok: false as const, error: "You cannot remove your own admin role." };
    }
    await prisma.user.update({ where: { id: target.id }, data: { platformRole: role } });
  }
  if (input.name !== undefined) {
    await prisma.user.update({ where: { id: target.id }, data: { name: input.name.trim() || null } });
  }
  if (input.plan !== undefined) {
    const plan = parsePlan(input.plan);
    if (!plan) return { ok: false as const, error: "Choose a valid plan." };
    const billing = billingForPlan(plan, await getTrialDays());
    if (target.billing) {
      await prisma.billingAccount.update({ where: { id: target.billing.id }, data: billing });
    } else {
      await prisma.billingAccount.create({ data: { ownerUserId: target.id, ...billing } });
    }
  }
  if (input.suspended !== undefined) {
    if (input.suspended && input.actorUserId === target.id) {
      return { ok: false as const, error: "You cannot suspend your own admin account." };
    }
    await prisma.user.update({
      where: { id: target.id },
      data: { suspendedAt: input.suspended ? new Date() : null },
    });
    if (input.suspended) await prisma.session.deleteMany({ where: { userId: target.id } });
  }
  await audit({
    actorId: input.actorId ?? null,
    action: "user.update",
    entityType: "user",
    entityId: target.id,
    metadata: {
      email: target.email,
      name: input.name,
      role: input.role,
      plan: input.plan,
      suspended: input.suspended,
    },
  });
  return { ok: true as const, user: await serializeUser(target.id) };
}

export async function deleteAdminUser(input: {
  userId: string;
  confirmEmail: string;
  actorId?: string | null;
  actorUserId?: string | null;
}) {
  const target = await prisma.user.findUnique({ where: { id: input.userId } });
  if (!target) return { ok: false as const, error: "User not found." };
  if (input.actorUserId === target.id) return { ok: false as const, error: "You cannot delete your own account." };
  if (cleanEmail(input.confirmEmail) !== target.email) {
    return { ok: false as const, error: "Type the user's email to confirm deletion." };
  }
  await prisma.user.delete({ where: { id: target.id } });
  await audit({
    actorId: input.actorId ?? null,
    action: "user.delete",
    entityType: "user",
    entityId: target.id,
    metadata: { email: target.email },
  });
  return { ok: true as const };
}

export async function setUserSuspendedOp(input: {
  userId: string;
  suspended: boolean;
  actorId: string;
}) {
  return updateAdminUser({
    userId: input.userId,
    suspended: input.suspended,
    actorId: input.actorId,
    actorUserId: input.actorId,
  });
}

export async function sendUserInvite(input: { userId: string; actorId?: string | null }) {
  const user = await prisma.user.findUnique({ where: { id: input.userId } });
  if (!user) return { ok: false as const, error: "User not found." };
  if (user.suspendedAt) return { ok: false as const, error: "This account is suspended." };
  const appName = await getAppName();
  const link = `${appUrl()}/login`;
  await sendEmail({
    to: user.email,
    subject: `Sign in to ${appName}`,
    text: `You have been invited to ${appName}. Sign in with this email at ${link}. A one-time code will be sent when you request it.`,
    html: `<p>You have been invited to <strong>${appName}</strong>.</p><p>Sign in with <strong>${user.email}</strong> at <a href="${link}">${link}</a>. A one-time code will be sent when you request it.</p>`,
  });
  await audit({
    actorId: input.actorId ?? null,
    action: "user.invite",
    entityType: "user",
    entityId: user.id,
    metadata: { email: user.email },
  });
  return { ok: true as const };
}

export async function saveAppSettings(input: {
  trialDays?: string;
  signupsEnabled?: string;
  emailFrom?: string;
  appName?: string;
  tagline?: string;
  actorId?: string | null;
}) {
  const updates: Record<string, string> = {};
  if (input.trialDays !== undefined) {
    const n = Number.parseInt(input.trialDays, 10);
    if (!Number.isFinite(n) || n < 0 || n > 90) return { ok: false as const, error: "Trial length must be 0–90 days." };
    updates[SETTING_KEYS.trialDays] = String(n);
  }
  if (input.signupsEnabled !== undefined) {
    updates[SETTING_KEYS.signupsEnabled] = input.signupsEnabled === "true" || input.signupsEnabled === "on" ? "true" : "false";
  }
  if (input.emailFrom !== undefined) updates[SETTING_KEYS.emailFrom] = input.emailFrom.trim();
  if (input.appName !== undefined) updates[SETTING_KEYS.appName] = input.appName.trim();
  if (input.tagline !== undefined) updates[SETTING_KEYS.tagline] = input.tagline.trim();
  for (const [key, value] of Object.entries(updates)) {
    await setSetting(key, value, input.actorId);
  }
  await audit({
    actorId: input.actorId ?? null,
    action: "settings.update",
    entityType: "settings",
    metadata: { keys: Object.keys(updates) },
  });
  return { ok: true as const };
}

const INTEGRATION_KEYS = new Set([
  "POSTFORME_API_KEY",
  "POSTFORME_WEBHOOK_SECRET",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "RESEND_API_KEY",
  "EMAIL_FROM",
]);

export async function saveIntegrationSecret(input: { key: string; value: string; actorId?: string | null }) {
  if (!INTEGRATION_KEYS.has(input.key)) return { ok: false as const, error: "Unknown integration." };
  const value = input.value.trim();
  // Ignore masked placeholders so a save without a new secret does not overwrite.
  if (!value || value.includes("•")) return { ok: false as const, error: "Enter a new secret to update it." };
  await setSetting(input.key, value, input.actorId);
  await audit({
    actorId: input.actorId ?? null,
    action: "integration.update",
    entityType: "integration",
    entityId: input.key,
  });
  return { ok: true as const };
}

export async function clearIntegrationSecret(input: { key: string; actorId?: string | null }) {
  if (!INTEGRATION_KEYS.has(input.key)) return { ok: false as const, error: "Unknown integration." };
  await setSetting(input.key, "", input.actorId);
  await audit({
    actorId: input.actorId ?? null,
    action: "integration.clear",
    entityType: "integration",
    entityId: input.key,
  });
  return { ok: true as const };
}

export async function createCustomerWebhookOp(input: {
  workspaceId: string;
  url: string;
  events: string[];
  actorId?: string | null;
}) {
  const url = input.url.trim();
  if (!/^https?:\/\//i.test(url)) return { ok: false as const, error: "Enter a valid webhook URL." };
  const workspace = await prisma.workspace.findUnique({ where: { id: input.workspaceId } });
  if (!workspace) return { ok: false as const, error: "Brand not found." };
  const secret = `whsec_${randomBytes(24).toString("hex")}`;
  const hook = await prisma.customerWebhook.create({
    data: {
      workspaceId: workspace.id,
      url,
      secret,
      events: input.events.length ? input.events : ["post.published", "post.failed"],
      enabled: true,
    },
  });
  await audit({
    actorId: input.actorId ?? null,
    action: "webhook.create",
    entityType: "webhook",
    entityId: hook.id,
    metadata: { workspaceId: workspace.id, url },
  });
  return { ok: true as const, webhook: { id: hook.id, url: hook.url, secret, events: hook.events } };
}

export async function setCustomerWebhookEnabled(input: { id: string; enabled: boolean; actorId?: string | null }) {
  const hook = await prisma.customerWebhook.findUnique({ where: { id: input.id } });
  if (!hook) return { ok: false as const, error: "Webhook not found." };
  await prisma.customerWebhook.update({ where: { id: hook.id }, data: { enabled: input.enabled } });
  await audit({
    actorId: input.actorId ?? null,
    action: input.enabled ? "webhook.enable" : "webhook.disable",
    entityType: "webhook",
    entityId: hook.id,
  });
  return { ok: true as const };
}

export async function deleteCustomerWebhookOp(input: { id: string; actorId?: string | null }) {
  const hook = await prisma.customerWebhook.findUnique({ where: { id: input.id } });
  if (!hook) return { ok: false as const, error: "Webhook not found." };
  await prisma.customerWebhook.delete({ where: { id: hook.id } });
  await audit({
    actorId: input.actorId ?? null,
    action: "webhook.delete",
    entityType: "webhook",
    entityId: hook.id,
  });
  return { ok: true as const };
}

export function newApiTokenValue() {
  return `szl_${randomBytes(32).toString("base64url")}`;
}

export async function createApiTokenOp(input: {
  name: string;
  scope: string;
  workspaceId?: string;
  actorId?: string | null;
}) {
  const name = input.name.trim();
  if (name.length < 2 || name.length > 80) return { ok: false as const, error: "Give the token a name." };
  const scope = input.scope.trim().toUpperCase();
  if (scope !== "SUPERADMIN" && scope !== "WORKSPACE") {
    return { ok: false as const, error: "Scope must be superadmin or a workspace." };
  }
  let workspaceId: string | null = null;
  if (scope === "WORKSPACE") {
    if (!input.workspaceId) return { ok: false as const, error: "Choose a brand for this token." };
    const workspace = await prisma.workspace.findUnique({ where: { id: input.workspaceId } });
    if (!workspace) return { ok: false as const, error: "Brand not found." };
    workspaceId = workspace.id;
  }
  const token = newApiTokenValue();
  const prefix = token.slice(0, 12);
  const row = await prisma.apiKey.create({
    data: {
      name,
      prefix,
      hashedKey: hashValue(token),
      scope: scope === "SUPERADMIN" ? "SUPERADMIN" : "WORKSPACE",
      workspaceId,
      createdById: input.actorId ?? null,
    },
  });
  await audit({
    actorId: input.actorId ?? null,
    action: "token.create",
    entityType: "api_key",
    entityId: row.id,
    metadata: { name, scope, prefix, workspaceId },
  });
  return { ok: true as const, token: { id: row.id, name, prefix, scope: row.scope, workspaceId, plaintext: token } };
}

export async function revokeApiTokenOp(input: { id: string; actorId?: string | null }) {
  const key = await prisma.apiKey.findUnique({ where: { id: input.id } });
  if (!key || key.revokedAt) return { ok: false as const, error: "Token not found." };
  await prisma.apiKey.update({ where: { id: key.id }, data: { revokedAt: new Date() } });
  await audit({
    actorId: input.actorId ?? null,
    action: "token.revoke",
    entityType: "api_key",
    entityId: key.id,
    metadata: { name: key.name, prefix: key.prefix },
  });
  return { ok: true as const };
}
