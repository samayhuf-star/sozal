import "server-only";

import type { Prisma } from "@prisma/client";

import { planBulk, summarizePlans, type BulkRequest, type PlanContext, type PlanPost, type PostPlan } from "@/lib/bulk-posts";
import { prisma } from "@/lib/db";
import { cancelPublish } from "@/lib/jobs/queue";
import { schedulePostJob } from "@/lib/publishing";

export type BulkActor = {
  /** The signed-in user, or null for an API key. */
  userId: string | null;
  source: "ui" | "api";
  /** Label stored in the audit log for API callers (key name). Never a secret. */
  label?: string | null;
  /** Brands the caller may change. null means every brand (superadmin key). */
  workspaceIds: string[] | null;
};

export type BulkResultRow = {
  postId: string;
  brandId: string | null;
  outcome: PostPlan["outcome"];
  reason?: string;
  changes: string[];
  warnings: string[];
  before: PostPlan["before"];
  after: PostPlan["after"];
};

export type BulkResult = {
  dryRun: boolean;
  action: BulkRequest["action"]["type"];
  summary: ReturnType<typeof summarizePlans>;
  results: BulkResultRow[];
  /** Problems talking to the job queue after the database write. Posts are saved either way. */
  jobWarnings: string[];
};

function row(plan: PostPlan): BulkResultRow {
  return {
    postId: plan.postId,
    brandId: plan.workspaceId || null,
    outcome: plan.outcome,
    reason: plan.reason,
    changes: plan.changes,
    warnings: plan.warnings,
    before: plan.before,
    after: plan.after,
  };
}

async function loadState(request: BulkRequest, actor: BulkActor, now: Date) {
  const ids = [...new Set(request.postIds)];
  const posts = await prisma.post.findMany({
    where: { id: { in: ids }, ...(actor.workspaceIds ? { workspaceId: { in: actor.workspaceIds } } : {}) },
    include: { targets: { include: { socialAccount: { select: { platform: true } } } } },
  });
  const workspaceIds = [...new Set(posts.map((post) => post.workspaceId))];
  const [accounts, taken] = await Promise.all([
    prisma.socialAccount.findMany({
      where: { workspaceId: { in: workspaceIds } },
      select: { id: true, workspaceId: true, platform: true, health: true, disconnectedAt: true, postformeAccountId: true },
    }),
    prisma.post.findMany({
      where: { workspaceId: { in: workspaceIds }, id: { notIn: ids }, status: { in: ["SCHEDULED", "PUBLISHING"] }, scheduledAt: { gte: now } },
      select: { workspaceId: true, scheduledAt: true },
    }),
  ]);
  const occupied = new Map<string, Set<number>>();
  for (const item of taken) {
    if (!item.scheduledAt) continue;
    const set = occupied.get(item.workspaceId) ?? new Set<number>();
    set.add(Math.floor(item.scheduledAt.getTime() / 60_000) * 60_000);
    occupied.set(item.workspaceId, set);
  }
  const planPosts: PlanPost[] = posts.map((post) => ({
    id: post.id,
    workspaceId: post.workspaceId,
    status: post.status,
    scheduledAt: post.scheduledAt,
    createdAt: post.createdAt,
    timezone: post.timezone,
    caption: post.caption,
    jobId: post.jobId,
    postformePostId: post.postformePostId,
    targets: post.targets.map((target) => ({ accountId: target.socialAccountId, platform: target.socialAccount.platform, captionOverride: target.captionOverride, status: target.status })),
  }));
  const context: PlanContext = { now, accounts, occupied };
  return { planPosts, context, jobIds: new Map(posts.map((post) => [post.id, post.jobId])) };
}

/**
 * Plan, and unless `dryRun`, apply a bulk change. All database writes (posts, targets, one audit row
 * per changed post) happen in one transaction. Queue jobs are cancelled/created after it commits.
 */
export async function runBulk(request: BulkRequest, actor: BulkActor): Promise<BulkResult> {
  const now = new Date();
  const { planPosts, context, jobIds } = await loadState(request, actor, now);
  const plans = planBulk(request, planPosts, context);
  const jobWarnings: string[] = [];

  if (request.dryRun) {
    return { dryRun: true, action: request.action.type, summary: summarizePlans(plans), results: plans.map(row), jobWarnings };
  }

  const toCancel: string[] = [];
  const toEnqueue: { postId: string; at: Date }[] = [];

  await prisma.$transaction(
    async (tx) => {
      for (const plan of plans) {
        if (plan.outcome !== "update" || !plan.write) continue;
        const write = plan.write;
        const claimed = await tx.post.updateMany({
          // Guard against the post changing (published, edited) between planning and writing.
          where: { id: plan.postId, status: plan.before.status as never, workspaceId: plan.workspaceId },
          data: {
            status: write.status as never,
            scheduledAt: write.scheduledAt,
            caption: write.caption,
            ...(write.cancelJob ? { jobId: null } : {}),
            ...(write.clearFailure ? { failureReason: null } : {}),
            ...(write.clearPostformeId ? { postformePostId: null } : {}),
          },
        });
        if (claimed.count === 0) {
          plan.outcome = "skip";
          plan.reason = "It changed while this was running. Try again.";
          plan.changes = [];
          plan.write = undefined;
          continue;
        }
        if (write.removeTargets.length) {
          await tx.postTarget.deleteMany({ where: { postId: plan.postId, socialAccountId: { in: write.removeTargets } } });
        }
        const targetStatus = write.status === "SCHEDULED" ? "SCHEDULED" : write.status === "DRAFT" ? "PENDING" : null;
        if (write.addTargets.length) {
          await tx.postTarget.createMany({
            data: write.addTargets.map((socialAccountId) => ({
              postId: plan.postId,
              socialAccountId,
              captionOverride: write.overrides[socialAccountId] ?? null,
              status: (targetStatus ?? "PENDING") as never,
            })),
          });
        }
        for (const [socialAccountId, captionOverride] of Object.entries(write.overrides)) {
          if (write.addTargets.includes(socialAccountId)) continue;
          await tx.postTarget.updateMany({ where: { postId: plan.postId, socialAccountId }, data: { captionOverride } });
        }
        if (targetStatus) {
          await tx.postTarget.updateMany({
            where: { postId: plan.postId, status: { notIn: ["PUBLISHED", "PUBLISHING", "REMINDED"] } },
            data: { status: targetStatus, ...(targetStatus === "SCHEDULED" ? { failureReason: null } : {}) },
          });
        }
        const metadata: Prisma.InputJsonValue = {
          source: actor.source,
          actor: actor.label ?? null,
          action: request.action.type,
          brandId: plan.workspaceId,
          changes: plan.changes,
          warnings: plan.warnings,
          before: plan.before,
          after: plan.after,
        };
        await tx.auditLog.create({ data: { actorId: actor.userId, action: `post.bulk.${request.action.type}`, entityType: "post", entityId: plan.postId, metadata } });
        if (write.cancelJob) toCancel.push(jobIds.get(plan.postId) ?? "");
        if (write.enqueueJob && write.scheduledAt) toEnqueue.push({ postId: plan.postId, at: write.scheduledAt });
      }
    },
    { timeout: 60_000, maxWait: 10_000 },
  );

  for (const jobId of toCancel) {
    if (!jobId) continue;
    try {
      await cancelPublish(jobId);
    } catch (error) {
      jobWarnings.push(`Could not cancel job ${jobId}: ${error instanceof Error ? error.message : "unknown error"}`);
    }
  }
  for (const item of toEnqueue) {
    try {
      await schedulePostJob(item.postId, item.at);
    } catch (error) {
      jobWarnings.push(`Post ${item.postId} is saved but its publish job could not be queued (${error instanceof Error ? error.message : "unknown error"}). The due-post sweep will pick it up.`);
    }
  }
  return { dryRun: false, action: request.action.type, summary: summarizePlans(plans), results: plans.map(row), jobWarnings };
}
