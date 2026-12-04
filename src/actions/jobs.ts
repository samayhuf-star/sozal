"use server";

import { revalidatePath } from "next/cache";

import { checkAccountHealth } from "@/lib/account-health-check";
import { actionError, safeAction } from "@/lib/api-error";
import { hasRole, requireUser, resolveWorkspace, userIsAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { JOBS } from "@/lib/jobs/handlers";
import { dismissJobRun, enqueueJob, executeJobRun, retryJobRun, runTracked } from "@/lib/jobs/orchestrator";
import { consumeRateLimit } from "@/lib/limits";
import { postForMeMode } from "@/lib/postforme";

function refresh() {
  revalidatePath("/dashboard/settings/jobs");
  revalidatePath("/dashboard", "layout");
}

/** May this user act on the run? Brand admins for brand jobs, platform admins for system jobs. */
async function authorizeRun(id: string) {
  const user = await requireUser();
  const run = await prisma.jobRun.findUnique({ where: { id }, select: { id: true, workspaceId: true } });
  if (!run) return { error: actionError("NOT_FOUND", "That job no longer exists.", "Refresh the page.") };
  if (!run.workspaceId) {
    if (!userIsAdmin(user)) return { error: actionError("FORBIDDEN", "Only a platform admin can manage system jobs.") };
    return { run };
  }
  const member = await prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId: run.workspaceId, userId: user.id } } });
  if (!member || !hasRole(member.role, "ADMIN")) return { error: actionError("FORBIDDEN", "Only a brand admin can manage this brand's jobs.") };
  return { run };
}

export async function retryJob(id: string) {
  return safeAction("retryJob", async () => {
    const auth = await authorizeRun(id);
    if ("error" in auth) return auth.error!;
    const result = await retryJobRun(id);
    refresh();
    if (!result.ok) return { ok: false as const, error: result.error };
    if (result.status === "SUCCEEDED") return { ok: true as const, message: "Job ran again and succeeded." };
    if (result.status === "DEAD") return actionError("UPSTREAM_FAILED", "The job failed again and stopped.", "Check the last error on the job.");
    if (result.status === "FAILED") return { ok: true as const, message: "Job failed again; another retry is scheduled." };
    return { ok: true as const, message: "Job queued." };
  });
}

export async function dismissDeadLetter(id: string) {
  return safeAction("dismissDeadLetter", async () => {
    const auth = await authorizeRun(id);
    if ("error" in auth) return auth.error!;
    await dismissJobRun(id);
    refresh();
    return { ok: true as const };
  });
}

async function adminBrands() {
  const user = await requireUser();
  const { scope } = await resolveWorkspace(user.id);
  return scope.filter((member) => hasRole(member.role, "ADMIN")).map((member) => member.workspaceId);
}

export async function runStatsSyncNow() {
  return safeAction("runStatsSyncNow", async () => {
    const ids = await adminBrands();
    if (ids.length === 0) return actionError("FORBIDDEN", "Only a brand admin can run a stats sync.");
    let ran = 0;
    let failed = 0;
    let limited = 0;
    for (const workspaceId of ids) {
      if (!(await consumeRateLimit(`stats-refresh:${workspaceId}`, 2, 60 * 60 * 1000))) {
        limited += 1;
        continue;
      }
      const row = await enqueueJob(JOBS.statsSync, { workspaceId });
      const status = await executeJobRun(row.id);
      if (status === "SUCCEEDED") ran += 1;
      else failed += 1;
    }
    refresh();
    revalidatePath("/dashboard/stats");
    revalidatePath("/dashboard/analytics");
    if (ran === 0 && failed === 0) return actionError("RATE_LIMITED", "Stats were synced recently.", "Each brand can sync twice an hour. Try again later.");
    if (ran === 0) return actionError("UPSTREAM_FAILED", "The stats sync failed.", "It will retry automatically; see the job list.");
    return {
      ok: true as const,
      message: `Stats synced for ${ran} brand${ran === 1 ? "" : "s"}${failed ? `, ${failed} failed (will retry)` : ""}${limited ? `, ${limited} skipped (synced recently)` : ""}.`,
    };
  });
}

export async function checkConnectionsNow() {
  return safeAction("checkConnectionsNow", async () => {
    const ids = await adminBrands();
    if (ids.length === 0) return actionError("FORBIDDEN", "Only a brand admin can check connections.");
    if (postForMeMode() !== "live") return actionError("VALIDATION", "Connection checks need Post for Me.", "Add the Post for Me API key in Admin > Integrations.");
    const result = await runTracked({
      name: JOBS.healthCheck,
      kind: "accounts",
      workspaceId: ids.length === 1 ? ids[0] : null,
      payload: { workspaceIds: ids },
      handler: () => checkAccountHealth({ workspaceIds: ids, force: true }),
    });
    refresh();
    revalidatePath("/dashboard/accounts");
    revalidatePath("/dashboard/stats");
    if (!result) return actionError("UPSTREAM_FAILED", "Couldn't reach Post for Me.", "It will retry automatically; see the job list.");
    return {
      ok: true as const,
      message: result.disconnected
        ? `Checked ${result.checked} accounts: ${result.disconnected} need attention.`
        : `Checked ${result.checked} accounts: all connected.`,
    };
  });
}

/**
 * Dev/demo only (platform ADMIN + SOZAL_DEMO_SEED=1): inserts sample notifications and job runs for
 * screenshots. Never creates or publishes posts.
 */
export async function seedDemoActivity() {
  return safeAction("seedDemoActivity", async () => {
    const user = await requireUser();
    if (process.env.SOZAL_DEMO_SEED !== "1") return actionError("FORBIDDEN", "Demo seeding is turned off.", "Set SOZAL_DEMO_SEED=1 on a dev server.");
    if (!userIsAdmin(user)) return actionError("FORBIDDEN", "Only a platform admin can seed demo data.");
    const { current } = await resolveWorkspace(user.id);
    const workspaceId = current?.workspaceId ?? null;
    const now = Date.now();
    const minutes = (n: number) => new Date(now - n * 60_000);
    await prisma.notification.createMany({
      data: [
        { userId: user.id, workspaceId, kind: "POST_PUBLISHED", severity: "success", title: "Post published", body: "Demo: Monday tips carousel", actionUrl: "/dashboard/history", actionLabel: "View post", createdAt: minutes(5) },
        { userId: user.id, workspaceId, kind: "POST_FAILED", severity: "error", title: "Post failed to publish", body: "Demo: Instagram rejected the video (aspect ratio).", actionUrl: "/dashboard/history?status=FAILED", actionLabel: "Review", createdAt: minutes(42) },
        { userId: user.id, workspaceId, kind: "ACCOUNT_DISCONNECTED", severity: "error", title: "LinkedIn @demo is disconnected", body: "Demo: scheduled posts to this account will fail until you reconnect it.", actionUrl: "/dashboard/accounts", actionLabel: "Reconnect", createdAt: minutes(90) },
        { userId: user.id, workspaceId, kind: "SYNC_DONE", severity: "success", title: "Stats updated for 6 accounts", actionUrl: "/dashboard/stats", actionLabel: "Open Stats", createdAt: minutes(180), readAt: minutes(170) },
        { userId: user.id, workspaceId, kind: "JOB_FAILED", severity: "error", title: "Stats sync failed and stopped retrying", body: "Demo: Post for Me 503", actionUrl: "/dashboard/settings/jobs?tab=dead", actionLabel: "View jobs", createdAt: minutes(240) },
        { userId: user.id, workspaceId, kind: "INFO", severity: "info", title: "Demo notification", body: "Seeded for screenshots.", createdAt: minutes(600), readAt: minutes(590) },
      ],
    });
    await prisma.jobRun.createMany({
      data: [
        { name: JOBS.statsSync, kind: "stats", workspaceId, status: "SUCCEEDED", attempts: 1, maxAttempts: 4, startedAt: minutes(181), finishedAt: minutes(180), payload: { demo: true }, result: { accounts: 6, ok: 6 } },
        { name: JOBS.publishSweep, kind: "system", workspaceId, status: "SUCCEEDED", attempts: 1, maxAttempts: 4, startedAt: minutes(30), finishedAt: minutes(30), payload: { demo: true }, result: 2 },
        { name: JOBS.healthCheck, kind: "accounts", workspaceId, status: "FAILED", attempts: 2, maxAttempts: 4, startedAt: minutes(12), finishedAt: minutes(12), nextRunAt: new Date(now + 60 * 60_000), lastError: "Demo: Post for Me 502 Bad Gateway", payload: { demo: true } },
        { name: JOBS.statsSync, kind: "stats", workspaceId, status: "DEAD", attempts: 4, maxAttempts: 4, startedAt: minutes(241), finishedAt: minutes(240), deadLetteredAt: minutes(240), lastError: "Demo: Post for Me 503 Service Unavailable", payload: { demo: true } },
        { name: JOBS.metricsRefresh, kind: "system", workspaceId, status: "RUNNING", attempts: 1, maxAttempts: 4, startedAt: minutes(1), payload: { demo: true } },
      ],
    });
    refresh();
    return { ok: true as const, message: "Demo notifications and jobs added." };
  });
}
