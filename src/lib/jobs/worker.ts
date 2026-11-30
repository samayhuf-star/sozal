import { PUBLISH_QUEUE, getBoss } from "@/lib/jobs/queue";
import { syncAnalytics } from "@/lib/analytics-sync";
import { publishPost, sweepDuePosts } from "@/lib/publishing";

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
    console.info("[sozal] pg-boss worker started");
  } catch (error) {
    console.error("[sozal] pg-boss failed to start. Due posts will still be swept.", error);
  }

  setInterval(() => {
    void sweepDuePosts().catch((error) => console.error("[sozal] sweep", error));
  }, 8000);
  void sweepDuePosts().catch((error) => console.error("[sozal] sweep", error));

  const SIX_HOURS = 6 * 60 * 60 * 1000;
  setInterval(() => {
    void syncAnalytics().catch((error) => console.error("[sozal] analytics sync", error));
  }, SIX_HOURS);
  setTimeout(() => {
    void syncAnalytics().catch((error) => console.error("[sozal] analytics sync", error));
  }, 60_000);
}
