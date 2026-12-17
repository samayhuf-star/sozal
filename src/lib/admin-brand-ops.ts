import "server-only";

import { randomBytes } from "crypto";
import type { MemberRole, PlanTier, PostStatus, SubscriptionStatus } from "@prisma/client";

import { isEmailAllowed, NOT_ALLOWED_MESSAGE } from "@/lib/allowlist";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { INTERNAL_BILLING, presentBilling } from "@/lib/entitlements";
import { TIMEZONES } from "@/lib/time";

// Superadmin operations on any brand (workspace), its members, accounts and posts.
// Shared by the /admin server actions and the /api/v1 superadmin routes. Callers must
// check that the actor is a platform admin or a SUPERADMIN API token before calling.

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOGO_MAX_CHARS = 420_000;
const LOGO_PREFIX = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i;
const MEMBER_ROLES: MemberRole[] = ["OWNER", "ADMIN", "EDITOR", "VIEWER"];
const PLANS: PlanTier[] = ["TRIAL", "INDIVIDUAL", "AGENCY", "ENTERPRISE"];
const STATUSES: SubscriptionStatus[] = ["NONE", "TRIALING", "ACTIVE", "PAST_DUE", "CANCELED", "INCOMPLETE"];
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;

type Actor = { actorId?: string | null };

function fail(error: string, status = 400) {
  return { ok: false as const, error, status };
}

function cleanEmail(value: string) {
  return value.trim().toLowerCase();
}

function slugify(name: string) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `${base || "brand"}-${randomBytes(3).toString("hex")}`;
}

function parseLogo(logo: string | null | undefined): { ok: true; logoUrl?: string | null } | { ok: false; error: string } {
  if (logo === undefined) return { ok: true };
  if (logo === null || logo === "") return { ok: true, logoUrl: null };
  const value = logo.trim();
  if (!LOGO_PREFIX.test(value)) return { ok: false, error: "Logo must be a PNG, JPG, WEBP, or GIF data URI." };
  if (value.length > LOGO_MAX_CHARS) return { ok: false, error: "Logo must be under 300 KB." };
  return { ok: true, logoUrl: value };
}

function parseRole(value: string | undefined | null): MemberRole | null {
  const role = (value ?? "").trim().toUpperCase();
  return MEMBER_ROLES.includes(role as MemberRole) ? (role as MemberRole) : null;
}

async function ensureUserWithBilling(email: string) {
  const user = await prisma.user.upsert({ where: { email }, create: { email }, update: {} });
  let billing = await prisma.billingAccount.findUnique({ where: { ownerUserId: user.id } });
  if (!billing) {
    billing = await prisma.billingAccount.create({
      data: { ownerUserId: user.id, ...INTERNAL_BILLING },
    });
  }
  return { user, billing };
}

export async function serializeBrand(id: string) {
  const brand = await prisma.workspace.findUnique({
    where: { id },
    include: {
      billingAccount: { include: { owner: { select: { id: true, email: true, name: true } } } },
      members: { orderBy: { createdAt: "asc" }, include: { user: { select: { id: true, email: true, name: true } } } },
      accounts: { orderBy: { createdAt: "asc" }, select: { id: true, platform: true, username: true, displayName: true, health: true } },
      _count: { select: { posts: true, media: true } },
    },
  });
  if (!brand) return null;
  return {
    id: brand.id,
    name: brand.name,
    slug: brand.slug,
    timezone: brand.timezone,
    hasLogo: Boolean(brand.logoUrl),
    owner: brand.billingAccount.owner,
    billing: {
      id: brand.billingAccount.id,
      ...presentBilling(brand.billingAccount.plan),
      currentPeriodEnd: brand.billingAccount.currentPeriodEnd,
    },
    members: brand.members.map((m) => ({ userId: m.user.id, email: m.user.email, name: m.user.name, role: m.role })),
    accounts: brand.accounts,
    posts: brand._count.posts,
    media: brand._count.media,
    createdAt: brand.createdAt,
  };
}

/** Create a brand for any owner. Superadmin path: no plan brand cap. */
export async function adminCreateBrand(input: Actor & {
  name: string;
  ownerEmail: string;
  timezone?: string;
  logo?: string | null;
}) {
  const name = (input.name ?? "").trim();
  if (name.length < 2 || name.length > 80) return fail("Use a brand name between 2 and 80 characters.");
  const ownerEmail = cleanEmail(input.ownerEmail ?? "");
  if (!EMAIL.test(ownerEmail)) return fail("ownerEmail must be a valid email.");
  if (!isEmailAllowed(ownerEmail)) return fail(NOT_ALLOWED_MESSAGE, 403);
  const timezone = input.timezone && TIMEZONES.includes(input.timezone as (typeof TIMEZONES)[number]) ? input.timezone : "Asia/Kolkata";
  const logo = parseLogo(input.logo);
  if (!logo.ok) return fail(logo.error);

  const { user, billing } = await ensureUserWithBilling(ownerEmail);
  const workspace = await prisma.workspace.create({
    data: {
      name,
      slug: slugify(name),
      timezone,
      logoUrl: logo.logoUrl ?? undefined,
      billingAccountId: billing.id,
      postformeExternalId: `pending-${randomBytes(8).toString("hex")}`,
      members: { create: { userId: user.id, role: "OWNER" } },
    },
  });
  await prisma.workspace.update({ where: { id: workspace.id }, data: { postformeExternalId: workspace.id } });
  await audit({ actorId: input.actorId ?? null, action: "admin.brand.create", entityType: "workspace", entityId: workspace.id, metadata: { name, ownerEmail } });
  return { ok: true as const, brand: await serializeBrand(workspace.id) };
}

/** Edit any field an admin may change on a brand, including its owner's plan and status. */
export async function adminUpdateBrand(input: Actor & {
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
  const brand = await prisma.workspace.findUnique({ where: { id: input.brandId }, include: { billingAccount: true } });
  if (!brand) return fail("Brand not found.", 404);
  const data: { name?: string; slug?: string; timezone?: string; logoUrl?: string | null; billingAccountId?: string } = {};

  if (input.name !== undefined) {
    const name = input.name.trim();
    if (name.length < 2 || name.length > 80) return fail("Use a brand name between 2 and 80 characters.");
    data.name = name;
  }
  if (input.slug !== undefined) {
    const slug = input.slug.trim().toLowerCase();
    if (!SLUG.test(slug)) return fail("Slug may use lowercase letters, numbers, and dashes (max 60).");
    const clash = await prisma.workspace.findFirst({ where: { slug, id: { not: brand.id } } });
    if (clash) return fail("Another brand already uses that slug.");
    data.slug = slug;
  }
  if (input.timezone !== undefined) {
    if (!TIMEZONES.includes(input.timezone as (typeof TIMEZONES)[number])) return fail("Unknown timezone.");
    data.timezone = input.timezone;
  }
  const logo = parseLogo(input.logo);
  if (!logo.ok) return fail(logo.error);
  if (logo.logoUrl !== undefined) data.logoUrl = logo.logoUrl;

  let ownerUserId: string | null = null;
  if (input.ownerEmail !== undefined && input.ownerEmail.trim()) {
    const email = cleanEmail(input.ownerEmail);
    if (!EMAIL.test(email)) return fail("ownerEmail must be a valid email.");
    if (!isEmailAllowed(email)) return fail(NOT_ALLOWED_MESSAGE, 403);
    const { user, billing } = await ensureUserWithBilling(email);
    data.billingAccountId = billing.id;
    ownerUserId = user.id;
  }

  // Billing fields apply to the billing account that will own the brand after this update.
  const billingId = data.billingAccountId ?? brand.billingAccountId;
  const billingData: { plan?: PlanTier; status?: SubscriptionStatus; trialEndsAt?: Date | null } = {};
  if (input.plan !== undefined && input.plan !== "") {
    const plan = input.plan.trim().toUpperCase() as PlanTier;
    if (!PLANS.includes(plan)) return fail("plan must be TRIAL, INDIVIDUAL, AGENCY, or ENTERPRISE.");
    billingData.plan = plan === "TRIAL" ? "ENTERPRISE" : plan;
    billingData.status = "ACTIVE";
    billingData.trialEndsAt = null;
  }
  if (input.billingStatus !== undefined && input.billingStatus !== "") {
    const status = input.billingStatus.trim().toUpperCase() as SubscriptionStatus;
    if (!STATUSES.includes(status)) return fail(`billingStatus must be one of ${STATUSES.join(", ")}.`);
    billingData.status = "ACTIVE";
    billingData.trialEndsAt = null;
  }
  if (input.trialEndsAt !== undefined) {
    if (input.trialEndsAt !== null && input.trialEndsAt !== "") {
      const when = new Date(input.trialEndsAt);
      if (Number.isNaN(when.getTime())) return fail("trialEndsAt must be an ISO date.");
    }
    billingData.trialEndsAt = null;
    billingData.status = "ACTIVE";
  }

  if (Object.keys(data).length) await prisma.workspace.update({ where: { id: brand.id }, data });
  if (Object.keys(billingData).length) await prisma.billingAccount.update({ where: { id: billingId }, data: billingData });
  if (ownerUserId) {
    await prisma.workspaceMember.upsert({
      where: { workspaceId_userId: { workspaceId: brand.id, userId: ownerUserId } },
      create: { workspaceId: brand.id, userId: ownerUserId, role: "OWNER" },
      update: { role: "OWNER" },
    });
  }
  await audit({
    actorId: input.actorId ?? null,
    action: "admin.brand.update",
    entityType: "workspace",
    entityId: brand.id,
    metadata: {
      fields: Object.keys(data).filter((k) => k !== "logoUrl"),
      logoChanged: logo.logoUrl !== undefined,
      ownerEmail: input.ownerEmail ?? null,
      billing: { ...billingData, trialEndsAt: billingData.trialEndsAt?.toISOString() ?? billingData.trialEndsAt ?? undefined },
    },
  });
  return { ok: true as const, brand: await serializeBrand(brand.id) };
}

/** Permanently delete a brand with its accounts, posts, and media rows. Requires the exact name. */
export async function adminDeleteBrand(input: Actor & { brandId: string; confirmName: string }) {
  const brand = await prisma.workspace.findUnique({ where: { id: input.brandId } });
  if (!brand) return fail("Brand not found.", 404);
  if ((input.confirmName ?? "").trim() !== brand.name) return fail("Type the brand name exactly to confirm deletion.");
  await prisma.workspace.delete({ where: { id: brand.id } });
  await audit({ actorId: input.actorId ?? null, action: "admin.brand.delete", entityType: "workspace", entityId: brand.id, metadata: { name: brand.name, slug: brand.slug } });
  return { ok: true as const };
}

/** Add (or re-role) any user on any brand. Creates the user if the email is new. */
export async function adminSetMember(input: Actor & { brandId: string; email?: string; userId?: string; role: string }) {
  const role = parseRole(input.role);
  if (!role) return fail("role must be OWNER, ADMIN, EDITOR, or VIEWER.");
  const brand = await prisma.workspace.findUnique({ where: { id: input.brandId } });
  if (!brand) return fail("Brand not found.", 404);
  let userId = input.userId ?? null;
  if (!userId) {
    const email = cleanEmail(input.email ?? "");
    if (!EMAIL.test(email)) return fail("Provide a valid email or userId.");
    if (!isEmailAllowed(email)) return fail(NOT_ALLOWED_MESSAGE, 403);
    userId = (await prisma.user.upsert({ where: { email }, create: { email }, update: {} })).id;
  } else if (!(await prisma.user.findUnique({ where: { id: userId } }))) {
    return fail("User not found.", 404);
  }
  const existing = await prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId: brand.id, userId } } });
  if (existing?.role === "OWNER" && role !== "OWNER") {
    const owners = await prisma.workspaceMember.count({ where: { workspaceId: brand.id, role: "OWNER" } });
    if (owners <= 1) return fail("A brand needs at least one owner. Add another owner first.");
  }
  await prisma.workspaceMember.upsert({
    where: { workspaceId_userId: { workspaceId: brand.id, userId } },
    create: { workspaceId: brand.id, userId, role },
    update: { role },
  });
  await audit({ actorId: input.actorId ?? null, action: "admin.member.set", entityType: "workspace", entityId: brand.id, metadata: { userId, role } });
  return { ok: true as const, brand: await serializeBrand(brand.id) };
}

export async function adminRemoveMember(input: Actor & { brandId: string; userId: string }) {
  const member = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId: input.brandId, userId: input.userId } },
  });
  if (!member) return fail("Member not found.", 404);
  if (member.role === "OWNER") {
    const owners = await prisma.workspaceMember.count({ where: { workspaceId: input.brandId, role: "OWNER" } });
    if (owners <= 1) return fail("You cannot remove the last owner of a brand.");
  }
  await prisma.workspaceMember.delete({ where: { id: member.id } });
  await audit({ actorId: input.actorId ?? null, action: "admin.member.remove", entityType: "workspace", entityId: input.brandId, metadata: { userId: input.userId } });
  return { ok: true as const };
}

/** Edit a post's title/caption on any brand. Scheduling changes go through writePost. */
export async function adminUpdatePost(input: Actor & { postId: string; title?: string | null; caption?: string; mediaIds?: string[] }) {
  const post = await prisma.post.findUnique({ where: { id: input.postId } });
  if (!post) return fail("Post not found.", 404);
  if (post.status === "PUBLISHED" || post.status === "PUBLISHING") return fail("Published or publishing posts cannot be edited.");
  const data: { title?: string | null; caption?: string } = {};
  if (input.title !== undefined) data.title = input.title?.trim() || null;
  if (input.caption !== undefined) {
    if (input.caption.length > 10000) return fail("Caption is too long.");
    data.caption = input.caption;
  }
  if (input.mediaIds !== undefined) {
    const { swapPostMedia } = await import("@/lib/post-media");
    const swapped = await swapPostMedia({ postId: post.id, mediaIds: input.mediaIds, actorId: input.actorId ?? null });
    if (!swapped.ok) return fail(swapped.error, swapped.status);
  }
  await prisma.post.update({ where: { id: post.id }, data });
  await audit({ actorId: input.actorId ?? null, action: "admin.post.update", entityType: "post", entityId: post.id, metadata: { fields: Object.keys(data) } });
  return { ok: true as const };
}

const DELETABLE: PostStatus[] = ["DRAFT", "SCHEDULED", "FAILED"];

/** Delete a draft, failed, or not-yet-handed-off scheduled post. Requires confirm: "DELETE". */
export async function adminDeletePost(input: Actor & { postId: string; confirm: string }) {
  if (input.confirm !== "DELETE") return fail('Send confirm: "DELETE" to delete a post.');
  const post = await prisma.post.findUnique({ where: { id: input.postId } });
  if (!post) return fail("Post not found.", 404);
  if (!DELETABLE.includes(post.status)) return fail("Only draft, scheduled, or failed posts can be deleted.");
  if (post.postformePostId) return fail("This post was already handed to Post for Me and cannot be deleted here.");
  await prisma.post.delete({ where: { id: post.id } });
  await audit({ actorId: input.actorId ?? null, action: "admin.post.delete", entityType: "post", entityId: post.id, metadata: { workspaceId: post.workspaceId, status: post.status } });
  return { ok: true as const };
}

/** Update user fields not covered by updateAdminUser: email, billing status, trial end. */
export async function adminUpdateUserExtras(input: Actor & {
  userId: string;
  email?: string;
  billingStatus?: string;
  trialEndsAt?: string | null;
}) {
  const user = await prisma.user.findUnique({ where: { id: input.userId }, include: { billing: true } });
  if (!user) return fail("User not found.", 404);
  if (input.email !== undefined && input.email.trim()) {
    const email = cleanEmail(input.email);
    if (!EMAIL.test(email)) return fail("Enter a valid email.");
    if (email !== user.email) {
      if (await prisma.user.findUnique({ where: { email } })) return fail("Another user already has that email.");
      await prisma.user.update({ where: { id: user.id }, data: { email } });
      await prisma.session.deleteMany({ where: { userId: user.id } });
    }
  }
  const billingData: { status?: SubscriptionStatus; trialEndsAt?: Date | null; plan?: PlanTier } = {};
  if (input.billingStatus !== undefined && input.billingStatus !== "") {
    const status = input.billingStatus.trim().toUpperCase() as SubscriptionStatus;
    if (!STATUSES.includes(status)) return fail(`billingStatus must be one of ${STATUSES.join(", ")}.`);
    billingData.status = "ACTIVE";
    billingData.trialEndsAt = null;
  }
  if (input.trialEndsAt !== undefined) {
    if (input.trialEndsAt !== null && input.trialEndsAt !== "") {
      const when = new Date(input.trialEndsAt);
      if (Number.isNaN(when.getTime())) return fail("trialEndsAt must be an ISO date.");
    }
    billingData.trialEndsAt = null;
    billingData.status = "ACTIVE";
  }
  if (Object.keys(billingData).length) {
    if (user.billing) await prisma.billingAccount.update({ where: { id: user.billing.id }, data: billingData });
    else await prisma.billingAccount.create({ data: { ownerUserId: user.id, ...INTERNAL_BILLING } });
  }
  await audit({
    actorId: input.actorId ?? null,
    action: "admin.user.update",
    entityType: "user",
    entityId: user.id,
    metadata: { emailChanged: Boolean(input.email && cleanEmail(input.email) !== user.email), billingStatus: billingData.status, trialEndsAt: billingData.trialEndsAt?.toISOString() ?? null },
  });
  return { ok: true as const };
}

/** Sign a user out of every session. */
export async function adminRevokeSessions(input: Actor & { userId: string }) {
  const result = await prisma.session.deleteMany({ where: { userId: input.userId } });
  await audit({ actorId: input.actorId ?? null, action: "admin.user.sessions.revoke", entityType: "user", entityId: input.userId, metadata: { count: result.count } });
  return { ok: true as const, revoked: result.count };
}
