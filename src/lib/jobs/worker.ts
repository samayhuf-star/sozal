import { runAutopilotBatch } from "@/lib/autopilot/engine";
import { prisma } from "@/lib/db";
import { renderPostCreative } from "@/lib/post-creative";
import { JOBS } from "@/lib/jobs/handlers";
import { runTracked, sweepJobRuns } from "@/lib/jobs/orchestrator";
import { AUTOPILOT_QUEUE, CREATIVE_QUEUE, PUBLISH_QUEUE, getBoss, type CreativeJob } from "@/lib/jobs/queue";
import { publishPost, refreshMetrics, reconcileStuckTargets, sweepDuePosts, syncPublishingPosts } from "@/lib/publishing";
import { startStatsSchedule } from "@/lib/jobs/stats";
import { syncAnalytics } from "@/lib/analytics-sync";

const globalForWorker = globalThis as unknown as { postlyWorker?: boolean };

async function workspaceOfPost(postId: string) {
  return (await prisma.post.findUnique({ where: { id: postId }, select: { workspaceId: true } }).catch(() => null))?.workspaceId ?? null;
}

// Each execution is recorded in JobRun (see orchestrator.ts). Sweeps that found nothing to do leave no row.
function sweepPosts() {
  return runTracked({ name: JOBS.publishSweep, handler: sweepDuePosts, isNoop: (count) => count === 0 });
}

function syncResults() {
  return runTracked({ name: JOBS.publishResults, handler: syncPublishingPosts, isNoop: (count) => count === 0 });
}

function reconcileTargets() {
  return runTracked({ name: JOBS.reconcileTargets, handler: reconcileStuckTargets, isNoop: (count) => count === 0 });
}

export async function startWorker() {
  if (globalForWorker.postlyWorker) return;
  globalForWorker.postlyWorker = true;

  let scheduled = false;
  try {
    const boss = await getBoss();
    await boss.work(PUBLISH_QUEUE, { pollingIntervalSeconds: 1 }, async (jobs) => {
      for (const job of jobs) {
        const data = job.data as { postId?: string };
        const postId = data.postId;
        if (!postId) continue;
        // pg-boss keeps its own retries, so re-throw after recording.
        await runTracked({
          name: JOBS.publishPost,
          kind: "post",
          workspaceId: await workspaceOfPost(postId),
          payload: { postId },
          maxAttempts: 1,
          rethrow: true,
          handler: () => publishPost(postId),
          isNoop: (didWork) => !didWork,
        });
      }
    });
    await boss.work(AUTOPILOT_QUEUE, { pollingIntervalSeconds: 5 }, async (jobs) => {
      for (const job of jobs) {
        const data = job.data as { batchId?: string };
        const batchId = data.batchId;
        if (!batchId) continue;
        const batch = await prisma.autopilotBatch.findUnique({ where: { id: batchId }, select: { workspaceId: true } }).catch(() => null);
        // Recorded only: Autopilot keeps its own logic and is never re-run automatically.
        await runTracked({
          name: JOBS.autopilot,
          kind: "autopilot",
          workspaceId: batch?.workspaceId ?? null,
          payload: { batchId },
          maxAttempts: 1,
          handler: () => runAutopilotBatch(batchId),
        });
      }
    });
    // Creative renders are heavy (Chromium + ffmpeg): one job per poll, never in parallel.
    await boss.work(CREATIVE_QUEUE, { pollingIntervalSeconds: 5, batchSize: 1 }, async (jobs) => {
      for (const job of jobs) {
        const data = job.data as Partial<CreativeJob>;
        if (!data.postId || !data.mode || !data.actorId) continue;
        const { postId, mode, actorId } = data as CreativeJob;
        await runTracked({
          name: JOBS.creative,
          kind: "creative",
          workspaceId: await workspaceOfPost(postId),
          payload: { postId, mode },
          maxAttempts: 1,
          handler: () => renderPostCreative({ postId, mode, actorId }),
        });
      }
    });
    console.info("[sozal] pg-boss worker started");
    await startStatsSchedule(boss)
      .then(() => {
        scheduled = true;
      })
      .catch((error) => console.error("[sozal] schedules (stats, health, job sweep)", error));
  } catch (error) {
    console.error("[sozal] pg-boss failed to start. Due posts will still be swept.", error);
  }

  setInterval(() => {
    void sweepPosts();
    void syncResults();
  }, 8000);
  // Hourly: refresh stats for anything published in the last 14 days.
  setInterval(() => {
    const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    void runTracked({
      name: JOBS.metricsRefresh,
      handler: () => refreshMetrics({ post: { publishedAt: { gte: since } } }),
      isNoop: (updated) => updated === 0,
    });
  }, 60 * 60 * 1000);
  // Without pg-boss schedules, still retry failed JobRuns every minute.
  if (!scheduled) {
    setInterval(() => {
      void sweepJobRuns().catch((error) => console.error("[sozal] job sweep", error));
    }, 60_000);
  }
  void sweepPosts();
  // Every 10 minutes (and once shortly after boot): settle targets stuck SCHEDULED after their post was due.
  setInterval(() => {
    void reconcileTargets();
  }, 10 * 60_000);
  setTimeout(() => {
    void reconcileTargets();
  }, 45_000);
  // Every 6 hours (and once a minute after boot): store follower counts for the admin analytics.
  const SIX_HOURS = 6 * 60 * 60 * 1000;
  setInterval(() => {
    void syncAnalytics().catch((error) => console.error("[sozal] analytics sync", error));
  }, SIX_HOURS);
  setTimeout(() => {
    void syncAnalytics().catch((error) => console.error("[sozal] analytics sync", error));
  }, 60_000);
}
