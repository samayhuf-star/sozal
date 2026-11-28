import "server-only";

import { randomBytes, timingSafeEqual } from "crypto";

import { prisma } from "@/lib/db";
import { adminEmails, env } from "@/lib/env";
import { brandLimitFor } from "@/lib/entitlements";
import { TIMEZONES } from "@/lib/time";

// Internal-only provisioning (bearer-guarded route). Does not touch the UI createWorkspace path or its caps.
const OWNER_POOL = ["internal-owner-1@sozal.pro", "internal-owner-2@sozal.pro", "internal-owner-3@sozal.pro"];
const LOGO_MAX_CHARS = 420_000;
const LOGO_PREFIX = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i;

export function tokenOk(header: string | null) {
  const expected = env("INTERNAL_PROVISION_TOKEN");
  if (!expected || expected.length < 24 || !header) return false;
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!m) return false;
  const a = Buffer.from(m[1]);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function slugify(name: string) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `${base || "brand"}-${randomBytes(3).toString("hex")}`;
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
  let logoUrl: string | undefined;
  if (input.logo) {
    const v = input.logo.trim();
    if (!LOGO_PREFIX.test(v) || v.length > LOGO_MAX_CHARS) return { status: 400, error: "invalid logo (png/jpg/webp/gif data URI under 300KB)" };
    logoUrl = v;
  }

  const poolEmails = input.ownerEmail ? [input.ownerEmail.trim().toLowerCase()] : OWNER_POOL;
  if (input.ownerEmail && !/^internal-owner-[0-9]+@sozal\.pro$/.test(poolEmails[0])) {
    return { status: 400, error: "ownerEmail must be an internal-owner-N@sozal.pro address" };
  }

  // Idempotent: same name under an internal owner returns the existing brand.
  const internalUsers = await prisma.user.findMany({ where: { email: { in: [...OWNER_POOL, ...poolEmails] } }, select: { id: true } });
  if (internalUsers.length) {
    const existing = await prisma.workspace.findFirst({
      where: { name, billingAccount: { ownerUserId: { in: internalUsers.map((u) => u.id) } } },
    });
    if (existing) return { status: 200, ok: true, created: false, workspaceId: existing.id, slug: existing.slug };
  }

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
      logoUrl,
      billingAccountId: chosen.billing.id,
      postformeExternalId: `pending-${randomBytes(8).toString("hex")}`,
      members: { create: { userId: chosen.user.id, role: "OWNER" } },
    },
  });
  await prisma.workspace.update({ where: { id: workspace.id }, data: { postformeExternalId: workspace.id } });

  // Also give the human admin(s) OWNER access so the brand shows in their UI.
  const members = (input.memberEmails?.length ? input.memberEmails : adminEmails()).map((e) => e.trim().toLowerCase()).filter(Boolean);
  for (const email of members) {
    const u = await prisma.user.upsert({ where: { email }, create: { email }, update: {} });
    await prisma.workspaceMember.upsert({
      where: { workspaceId_userId: { workspaceId: workspace.id, userId: u.id } },
      create: { workspaceId: workspace.id, userId: u.id, role: "OWNER" },
      update: {},
    });
  }

  return { status: 200, ok: true, created: true, workspaceId: workspace.id, slug: workspace.slug, owner: chosen.user.email };
}
