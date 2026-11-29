import "server-only";

import { randomBytes, timingSafeEqual } from "crypto";

import { prisma } from "@/lib/db";
import { adminEmails, env } from "@/lib/env";
import { brandLimitFor } from "@/lib/entitlements";
import { TIMEZONES } from "@/lib/time";
import { findSharedAppBrand, shouldAliasToSharedAppBrand } from "@/lib/shared-app-brand";

// Internal-only provisioning (bearer-guarded route). Does not touch the UI createWorkspace path or its caps.
const OWNER_POOL = ["internal-owner-1@sozal.pro", "internal-owner-2@sozal.pro", "internal-owner-3@sozal.pro"];
const LOGO_MAX_CHARS = 420_000;
const LOGO_PREFIX = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i;

function tokenMatches(headerToken: string, expected: string | undefined) {
  if (!expected || expected.length < 24) return false;
  const a = Buffer.from(headerToken);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function tokenOk(header: string | null) {
  if (!header) return false;
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!m) return false;
  return (
    tokenMatches(m[1], env("INTERNAL_PROVISION_TOKEN")) ||
    tokenMatches(m[1], env("INTERNAL_RECONCILE_TOKEN"))
  );
}

function slugify(name: string) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `${base || "brand"}-${randomBytes(3).toString("hex")}`;
}

function parseLogo(logo?: string | null) {
  if (!logo) return { ok: true as const, logoUrl: undefined as string | undefined };
  const v = logo.trim();
  if (!LOGO_PREFIX.test(v) || v.length > LOGO_MAX_CHARS) {
    return { ok: false as const, error: "invalid logo (png/jpg/webp/gif data URI under 300KB)" };
  }
  return { ok: true as const, logoUrl: v };
}

async function ensureEnterpriseOwner(email: string) {
  const user = await prisma.user.upsert({
    where: { email },
    create: { email, name: "Sozal internal owner" },
    update: {},
  });
  const existing = await prisma.billingAccount.findUnique({ where: { ownerUserId: user.id } });
  // Internal accounts: plan set directly, no Stripe ids, no payment.
  const billing = existing
    ? await prisma.billingAccount.update({
        where: { id: existing.id },
        data: { plan: "ENTERPRISE", status: "ACTIVE", trialEndsAt: null },
      })
    : await prisma.billingAccount.create({
        data: { ownerUserId: user.id, plan: "ENTERPRISE", status: "ACTIVE", trialEndsAt: null },
      });
  return { user, billing };
}

async function addOwnerMembers(workspaceId: string, emails: string[]) {
  const members: string[] = [];
  for (const email of emails) {
    const u = await prisma.user.upsert({ where: { email }, create: { email }, update: {} });
    await prisma.workspaceMember.upsert({
      where: { workspaceId_userId: { workspaceId, userId: u.id } },
      create: { workspaceId, userId: u.id, role: "OWNER" },
      update: {},
    });
    members.push(email);
  }
  return members;
}

function memberList(input?: string[]) {
  return (input?.length ? input : adminEmails()).map((e) => e.trim().toLowerCase()).filter(Boolean);
}

async function findExistingBrand(name: string, memberEmails: string[]) {
  const needle = name.trim().toLowerCase();
  const internalUsers = await prisma.user.findMany({
    where: { email: { in: OWNER_POOL } },
    select: { id: true },
  });
  if (internalUsers.length) {
    const underInternal = await prisma.workspace.findMany({
      where: { billingAccount: { ownerUserId: { in: internalUsers.map((u) => u.id) } } },
      select: { id: true, name: true, slug: true, logoUrl: true },
    });
    const hit = underInternal.find((w) => w.name.trim().toLowerCase() === needle);
    if (hit) return hit;
  }

  if (memberEmails.length) {
    const memberships = await prisma.workspaceMember.findMany({
      where: { user: { email: { in: memberEmails } } },
      select: { workspace: { select: { id: true, name: true, slug: true, logoUrl: true } } },
    });
    const hit = memberships.map((m) => m.workspace).find((w) => w.name.trim().toLowerCase() === needle);
    if (hit) return hit;
  }
  return null;
}

async function finishExisting(
  existing: { id: string; name: string; slug: string; logoUrl: string | null },
  memberEmails: string[],
  logoUrl?: string,
) {
  if (logoUrl && !existing.logoUrl) {
    await prisma.workspace.update({ where: { id: existing.id }, data: { logoUrl } });
  }
  await addOwnerMembers(existing.id, memberEmails);
  return { status: 200 as const, ok: true as const, created: false, workspaceId: existing.id, slug: existing.slug };
}

export async function listProvisionedBrands() {
  const admins = adminEmails();
  const internalUsers = await prisma.user.findMany({
    where: { email: { in: OWNER_POOL } },
    select: { id: true, email: true },
  });
  const workspaces = await prisma.workspace.findMany({
    where: {
      OR: [
        ...(internalUsers.length
          ? [{ billingAccount: { ownerUserId: { in: internalUsers.map((u) => u.id) } } }]
          : []),
        ...(admins.length ? [{ members: { some: { user: { email: { in: admins } } } } }] : []),
      ],
    },
    select: {
      id: true,
      name: true,
      slug: true,
      timezone: true,
      logoUrl: true,
      createdAt: true,
      billingAccount: { select: { owner: { select: { email: true } } } },
      members: { select: { role: true, user: { select: { email: true } } } },
      accounts: { where: { health: { not: "DISCONNECTED" } }, select: { platform: true, username: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  const seen = new Set<string>();
  return workspaces
    .filter((w) => {
      if (seen.has(w.id)) return false;
      seen.add(w.id);
      return true;
    })
    .map((w) => ({
      id: w.id,
      name: w.name,
      slug: w.slug,
      timezone: w.timezone,
      hasLogo: Boolean(w.logoUrl),
      owner: w.billingAccount.owner.email,
      members: w.members.map((m) => ({ email: m.user.email, role: m.role })),
      accounts: w.accounts,
    }));
}

export async function provisionBrand(input: {
  name: string;
  timezone?: string;
  logo?: string | null;
  ownerEmail?: string;
  memberEmails?: string[];
}) {
  const name = (input.name ?? "").trim();
  if (name.length < 2 || name.length > 80) return { status: 400, error: "name must be 2-80 chars" };
  const timezone = TIMEZONES.includes(input.timezone as (typeof TIMEZONES)[number]) ? input.timezone! : "Asia/Kolkata";
  const logo = parseLogo(input.logo);
  if (!logo.ok) return { status: 400, error: logo.error };

  const poolEmails = input.ownerEmail ? [input.ownerEmail.trim().toLowerCase()] : OWNER_POOL;
  if (input.ownerEmail && !/^internal-owner-[0-9]+@sozal\.pro$/.test(poolEmails[0])) {
    return { status: 400, error: "ownerEmail must be an internal-owner-N@sozal.pro address" };
  }

  const members = memberList(input.memberEmails);
  // App brands share one workspace ("Klenzer Apps"). Do not create a new brand per app.
  if (shouldAliasToSharedAppBrand(name)) {
    const shared = await findSharedAppBrand();
    if (!shared) return { status: 500, error: "Shared Klenzer Apps workspace is missing" };
    return finishExisting(shared, members, logo.logoUrl);
  }
  const existing = await findExistingBrand(name, members);
  if (existing) return finishExisting(existing, members, logo.logoUrl);

  // Pick the first internal owner with free capacity.
  let chosen: Awaited<ReturnType<typeof ensureEnterpriseOwner>> | null = null;
  for (const email of poolEmails) {
    const o = await ensureEnterpriseOwner(email);
    const count = await prisma.workspace.count({ where: { billingAccountId: o.billing.id } });
    if (count < brandLimitFor(o.billing, o.user.email)) {
      chosen = o;
      break;
    }
  }
  if (!chosen) return { status: 409, error: "No internal owner has free brand capacity" };

  const workspace = await prisma.workspace.create({
    data: {
      name,
      slug: slugify(name),
      timezone,
      logoUrl: logo.logoUrl,
      billingAccountId: chosen.billing.id,
      postformeExternalId: `pending-${randomBytes(8).toString("hex")}`,
      members: { create: { userId: chosen.user.id, role: "OWNER" } },
    },
  });
  await prisma.workspace.update({ where: { id: workspace.id }, data: { postformeExternalId: workspace.id } });
  await addOwnerMembers(workspace.id, members);

  return { status: 200, ok: true, created: true, workspaceId: workspace.id, slug: workspace.slug, owner: chosen.user.email };
}
