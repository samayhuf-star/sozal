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

const ROLE_RANK: Record<string, number> = { VIEWER: 0, EDITOR: 1, ADMIN: 2, OWNER: 3 };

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

export async function consolidateAppBrands(opts: { dryRun?: boolean } = {}) {
  const workspaces = await prisma.workspace.findMany({
    include: { members: true, _count: { select: { accounts: true, posts: true, media: true } } },
    orderBy: { createdAt: "asc" },
  });
  const plan = classifyWorkspaces(workspaces);
  if (!plan.survivorId) {
    return { ok: false as const, error: "Shared Klenzer Apps workspace was not found.", plan };
  }
  const survivor = workspaces.find((w) => w.id === plan.survivorId)!;
  const sources = workspaces.filter((w) => plan.merge.some((m) => m.id === w.id));

  if (opts.dryRun) {
    return {
      ok: true as const,
      dryRun: true,
      plan,
      renameTo: SHARED_APP_BRAND_NAME,
      move: sources.map((s) => ({
        id: s.id,
        name: s.name,
        accounts: s._count.accounts,
        posts: s._count.posts,
        media: s._count.media,
        members: s.members.length,
      })),
    };
  }

  const moved = await prisma.$transaction(async (tx) => {
    const summary: { id: string; name: string; accounts: number; posts: number; media: number; members: number }[] = [];

    for (const source of sources) {
      const [accounts, posts, media] = await Promise.all([
        tx.socialAccount.updateMany({ where: { workspaceId: source.id }, data: { workspaceId: survivor.id } }),
        tx.post.updateMany({ where: { workspaceId: source.id }, data: { workspaceId: survivor.id } }),
        tx.mediaAsset.updateMany({ where: { workspaceId: source.id }, data: { workspaceId: survivor.id } }),
      ]);
      await Promise.all([
        tx.apiKey.updateMany({ where: { workspaceId: source.id }, data: { workspaceId: survivor.id } }),
        tx.customerWebhook.updateMany({ where: { workspaceId: source.id }, data: { workspaceId: survivor.id } }),
        tx.creditLedger.updateMany({ where: { workspaceId: source.id }, data: { workspaceId: survivor.id } }),
        tx.importJob.updateMany({ where: { workspaceId: source.id }, data: { workspaceId: survivor.id } }),
      ]);

      const existing = await tx.workspaceMember.findMany({ where: { workspaceId: survivor.id } });
      const existingByUser = new Map(existing.map((m) => [m.userId, m]));
      for (const member of source.members) {
        const current = existingByUser.get(member.userId);
        if (!current) {
          await tx.workspaceMember.create({
            data: { workspaceId: survivor.id, userId: member.userId, role: member.role },
          });
          continue;
        }
        const nextRole =
          (ROLE_RANK[member.role] ?? 0) > (ROLE_RANK[current.role] ?? 0) ? member.role : current.role;
        if (nextRole !== current.role) {
          await tx.workspaceMember.update({ where: { id: current.id }, data: { role: nextRole } });
        }
      }

      await tx.workspace.delete({ where: { id: source.id } });
      summary.push({
        id: source.id,
        name: source.name,
        accounts: accounts.count,
        posts: posts.count,
        media: media.count,
        members: source.members.length,
      });
    }

    await tx.workspace.update({
      where: { id: survivor.id },
      data: { name: SHARED_APP_BRAND_NAME },
    });

    return summary;
  }, { timeout: 60_000 });

  const [after, switcher] = await Promise.all([
    prisma.workspace.findMany({
      select: { id: true, name: true, slug: true },
      orderBy: { createdAt: "asc" },
    }),
    switcherForEmail("samayhuf@gmail.com"),
  ]);

  return {
    ok: true as const,
    dryRun: false,
    plan,
    renamed: { id: survivor.id, from: survivor.name, to: SHARED_APP_BRAND_NAME, slug: survivor.slug },
    moved,
    remaining: after,
    switcher,
  };
}
