import { runAutopilotBatch } from "@/lib/autopilot/engine";
import { AUTOPILOT_QUEUE, PUBLISH_QUEUE, getBoss } from "@/lib/jobs/queue";
import { publishPost, refreshMetrics, sweepDuePosts, syncPublishingPosts } from "@/lib/publishing";
import { startStatsSchedule } from "@/lib/jobs/stats";

const globalForWorker = globalThis as unknown as { postlyWorker?: boolean };

export async function startWorker() {
  if (globalForWorker.postlyWorker) return;
  globalForWorker.postlyWorker = true;

  try {
    const boss = await getBoss();
    await boss.work(PUBLISH_QUEUE, { pollingIntervalSeconds: 1 }, async (jobs) => {
      for (const job of jobs) {
        const data = job.data as { postId?: string };
        if (data.postId) await publishPost(data.postId);
      }
    });
    await boss.work(AUTOPILOT_QUEUE, { pollingIntervalSeconds: 5 }, async (jobs) => {
      for (const job of jobs) {
        const data = job.data as { batchId?: string };
        if (data.batchId) await runAutopilotBatch(data.batchId);
      }
    });
    console.info("[sozal] pg-boss worker started");
    await startStatsSchedule(boss).catch((error) => console.error("[sozal] weekly stats schedule", error));
  } catch (error) {
    console.error("[sozal] pg-boss failed to start. Due posts will still be swept.", error);
  }

  setInterval(() => {
    void sweepDuePosts().catch((error) => console.error("[sozal] sweep", error));
    void syncPublishingPosts().catch((error) => console.error("[sozal] result sync", error));
  }, 8000);
  // Hourly: refresh stats for anything published in the last 14 days.
  setInterval(() => {
    const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    void refreshMetrics({ post: { publishedAt: { gte: since } } }).catch((error) => console.error("[sozal] metrics", error));
  }, 60 * 60 * 1000);
  void sweepDuePosts().catch((error) => console.error("[sozal] sweep", error));
}
