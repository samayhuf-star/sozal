import "server-only";

import { prisma } from "@/lib/db";

/** All mobile-app workspaces fold into this one brand. */
export const SHARED_APP_BRAND_NAME = "Klenzer Apps";
export const SHARED_APP_BRAND_ID = "cmx09losj0001qk3r3vnqcm8w";
export const SHARED_APP_BRAND_SLUG = "klenzer-d30351";

export const STANDALONE_BRAND_IDS = new Set([
  SHARED_APP_BRAND_ID,
  "cmx0035q30004pk3rcjaq8qfh", // AI Time Machine
  "cmx09m0ap0005qk3rrrjdupm1", // Krosz Visa
  "cmwxyopf20007nu3roc84w2f3", // Test Brand One
  "cmwxyoqbs000bnu3ry07nlr4r", // Test Brand Two
]);

export const STANDALONE_BRAND_NAMES = new Set([
  "klenzer apps",
  "ai time machine",
  "krosz visa",
  "test brand one",
  "test brand two",
]);

export function isStandaloneBrandName(name: string) {
  return STANDALONE_BRAND_NAMES.has(name.trim().toLowerCase());
}

export function shouldAliasToSharedAppBrand(name: string) {
  return !isStandaloneBrandName(name);
}

export async function findSharedAppBrand() {
  const byId = await prisma.workspace.findUnique({
    where: { id: SHARED_APP_BRAND_ID },
    select: { id: true, name: true, slug: true, logoUrl: true },
  });
  if (byId) return byId;
  const bySlug = await prisma.workspace.findUnique({
    where: { slug: SHARED_APP_BRAND_SLUG },
    select: { id: true, name: true, slug: true, logoUrl: true },
  });
  if (bySlug) return bySlug;
  return prisma.workspace.findFirst({
    where: { name: { equals: SHARED_APP_BRAND_NAME, mode: "insensitive" } },
    select: { id: true, name: true, slug: true, logoUrl: true },
  });
}

function jsonSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_key, item) => (typeof item === "bigint" ? item.toString() : item)));
}

export async function dumpWorkspaceBackup() {
  const workspaces = await prisma.workspace.findMany({

    include: {
      members: true,
      invites: true,
      accounts: true,
      posts: { include: { targets: true, media: true } },
      media: true,
      apiKeys: true,
      webhooks: true,
      credits: true,
    },
    orderBy: { createdAt: "asc" },
  });
  const importJobs = await prisma.importJob.findMany();
  const plan = classifyWorkspaces(workspaces);
  return jsonSafe({
    takenAt: new Date().toISOString(),
    plan,
    workspaces,
    importJobs,
  });
}

export function classifyWorkspaces<T extends { id: string; name: string; slug: string }>(workspaces: T[]) {
  const survivor = workspaces.find((w) => w.id === SHARED_APP_BRAND_ID) ?? null;
  const kept = workspaces.filter((w) => STANDALONE_BRAND_IDS.has(w.id));
  const merge = workspaces.filter((w) => !STANDALONE_BRAND_IDS.has(w.id));
  return {
    survivorId: survivor?.id ?? null,
    survivorName: survivor?.name ?? null,
    survivorSlug: survivor?.slug ?? null,
    keep: kept.map((w) => ({ id: w.id, name: w.name, slug: w.slug })),
    merge: merge.map((w) => ({ id: w.id, name: w.name, slug: w.slug })),
  };
}

export async function switcherForEmail(email: string) {
  const user = await prisma.user.findUnique({
    where: { email: email.toLowerCase() },
    select: {
      email: true,
      memberships: {
        include: { workspace: { select: { id: true, name: true, slug: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!user) return { email, brands: [] as { id: string; name: string; slug: string }[] };
  return {
    email: user.email,
    brands: user.memberships.map((m) => ({
      id: m.workspace.id,
      name: m.workspace.name,
      slug: m.workspace.slug,
      role: m.role,
    })),
  };
}
