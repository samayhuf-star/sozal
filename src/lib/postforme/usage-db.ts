import "server-only";

import type { PostStatus, TargetStatus } from "@prisma/client";

import { prisma } from "@/lib/db";
import { redactUpstream } from "@/lib/postforme/error-text";
import { bdtBoundaries } from "@/lib/postforme/usage-core";

const FAILED_POSTS: PostStatus[] = ["FAILED", "PARTIAL"];
const PENDING_TARGETS: TargetStatus[] = ["PENDING", "SCHEDULED", "PUBLISHING"];
export const USAGE_JOBS = ["stats-sync", "account-sync", "publish-results-sync", "publish-post"] as const;

export type WindowUsage = {
  label: string;
  since: Date;
  postsPublished: number;
  postsFailed: number;
  postsScheduled: number;
  targetsPublished: number;
  targetsFailed: number;
  targetsPending: number;
  handedToPfm: number;
  jobRuns: Record<(typeof USAGE_JOBS)[number], number>;
};

export type BrandUsage = {
  id: string;
  name: string;
  connectedAccounts: number;
  publishedThisMonth: number;
  published30d: number;
  failed30d: number;
  lastActivity: Date | null;
};

export type RecentError = { at: Date; source: string; message: string };

export type DbUsage = {
  windows: WindowUsage[];
  connectedAccounts: number;
  brands: BrandUsage[];
  errors: RecentError[];
};

export function cleanError(text: string | null | undefined) {
  const safe = redactUpstream((text ?? "").replace(/\s+/g, " ").trim());
  return safe.length > 160 ? `${safe.slice(0, 157)}...` : safe;
}

const connectedWhere = { disconnectedAt: null, health: { not: "DISCONNECTED" as const } };

async function windowUsage(label: string, since: Date): Promise<WindowUsage> {
  const [
    postsPublished,
    postsFailed,
    postsScheduled,
    targetsPublished,
    targetsFailed,
    targetsPending,
    handedToPfm,
    jobs,
  ] = await Promise.all([
    prisma.post.count({ where: { status: "PUBLISHED", publishedAt: { gte: since } } }),
    prisma.post.count({ where: { status: { in: FAILED_POSTS }, updatedAt: { gte: since } } }),
    prisma.post.count({ where: { status: "SCHEDULED", createdAt: { gte: since } } }),
    prisma.postTarget.count({ where: { status: "PUBLISHED", post: { publishedAt: { gte: since } } } }),
    prisma.postTarget.count({ where: { status: "FAILED", post: { updatedAt: { gte: since } } } }),
    prisma.postTarget.count({ where: { status: { in: PENDING_TARGETS }, post: { createdAt: { gte: since } } } }),
    prisma.post.count({ where: { postformePostId: { not: null }, createdAt: { gte: since } } }),
    prisma.jobRun.groupBy({
      by: ["name"],
      where: { name: { in: [...USAGE_JOBS] }, createdAt: { gte: since } },
      _count: { _all: true },
    }),
  ]);
  const jobRuns = Object.fromEntries(USAGE_JOBS.map((name) => [name, 0])) as WindowUsage["jobRuns"];
  for (const row of jobs) {
    if ((USAGE_JOBS as readonly string[]).includes(row.name)) jobRuns[row.name as keyof typeof jobRuns] = row._count._all;
  }
  return {
    label,
    since,
    postsPublished,
    postsFailed,
    postsScheduled,
    targetsPublished,
    targetsFailed,
    targetsPending,
    handedToPfm,
    jobRuns,
  };
}

export async function loadDbUsage(now = new Date()): Promise<DbUsage> {
  const hour = 60 * 60 * 1000;
  const bounds = bdtBoundaries(now);
  const since30 = new Date(now.getTime() - 30 * 24 * hour);

  const [windows, connectedAccounts, workspaces, accountsByBrand, monthPub, pub30, fail30, lastActive, jobErrors, targetErrors] =
    await Promise.all([
      Promise.all([
        windowUsage("Last 24 hours", new Date(now.getTime() - 24 * hour)),
        windowUsage("Last 7 days", new Date(now.getTime() - 7 * 24 * hour)),
        windowUsage("Last 30 days", since30),
        windowUsage("This month (BDT)", bounds.monthStart),
      ]),
      prisma.socialAccount.count({ where: connectedWhere }),
      prisma.workspace.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
      prisma.socialAccount.groupBy({ by: ["workspaceId"], where: connectedWhere, _count: { _all: true } }),
      prisma.post.groupBy({
        by: ["workspaceId"],
        where: { status: "PUBLISHED", publishedAt: { gte: bounds.monthStart } },
        _count: { _all: true },
      }),
      prisma.post.groupBy({
        by: ["workspaceId"],
        where: { status: "PUBLISHED", publishedAt: { gte: since30 } },
        _count: { _all: true },
      }),
      prisma.post.groupBy({
        by: ["workspaceId"],
        where: { status: { in: FAILED_POSTS }, updatedAt: { gte: since30 } },
        _count: { _all: true },
      }),
      prisma.post.groupBy({ by: ["workspaceId"], _max: { updatedAt: true } }),
      prisma.jobRun.findMany({
        where: { name: { in: [...USAGE_JOBS] }, lastError: { not: null } },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { name: true, lastError: true, createdAt: true },
      }),
      prisma.postTarget.findMany({
        where: { status: "FAILED", failureReason: { not: null } },
        orderBy: { post: { updatedAt: "desc" } },
        take: 5,
        select: { failureReason: true, post: { select: { updatedAt: true } }, socialAccount: { select: { platform: true } } },
      }),
    ]);

  const toMap = <T extends { workspaceId: string; _count: { _all: number } }>(rows: T[]) =>
    new Map(rows.map((row) => [row.workspaceId, row._count._all]));
  const accountMap = toMap(accountsByBrand);
  const monthMap = toMap(monthPub);
  const pubMap = toMap(pub30);
  const failMap = toMap(fail30);
  const lastMap = new Map(lastActive.map((row) => [row.workspaceId, row._max.updatedAt]));

  const brands = workspaces
    .map<BrandUsage>((workspace) => ({
      id: workspace.id,
      name: workspace.name,
      connectedAccounts: accountMap.get(workspace.id) ?? 0,
      publishedThisMonth: monthMap.get(workspace.id) ?? 0,
      published30d: pubMap.get(workspace.id) ?? 0,
      failed30d: failMap.get(workspace.id) ?? 0,
      lastActivity: lastMap.get(workspace.id) ?? null,
    }))
    .sort((a, b) => b.published30d - a.published30d || a.name.localeCompare(b.name));

  const errors: RecentError[] = [
    ...jobErrors.map((row) => ({ at: row.createdAt, source: `job: ${row.name}`, message: cleanError(row.lastError) })),
    ...targetErrors.map((row) => ({
      at: row.post.updatedAt,
      source: `target: ${row.socialAccount.platform.toLowerCase()}`,
      message: cleanError(row.failureReason),
    })),
  ]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, 8);

  return { windows, connectedAccounts, brands, errors };
}

export type DbSummary = { connectedAccounts: number; publishedThisMonth: number; failedThisMonth: number; handedThisMonth: number };

/** Three-count summary for the Overview card. Database only, never calls Post for Me. */
export async function loadDbSummary(now = new Date()): Promise<DbSummary> {
  const { monthStart } = bdtBoundaries(now);
  const [connectedAccounts, publishedThisMonth, failedThisMonth, handedThisMonth] = await Promise.all([
    prisma.socialAccount.count({ where: connectedWhere }),
    prisma.post.count({ where: { status: "PUBLISHED", publishedAt: { gte: monthStart } } }),
    prisma.post.count({ where: { status: { in: FAILED_POSTS }, updatedAt: { gte: monthStart } } }),
    prisma.post.count({ where: { postformePostId: { not: null }, createdAt: { gte: monthStart } } }),
  ]);
  return { connectedAccounts, publishedThisMonth, failedThisMonth, handedThisMonth };
}
