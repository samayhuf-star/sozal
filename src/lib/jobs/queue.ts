import "server-only";

import { PgBoss } from "pg-boss";

import { env } from "@/lib/env";

export const PUBLISH_QUEUE = "publish-post";
export const AUTOPILOT_QUEUE = "autopilot-batch";
export const CREATIVE_QUEUE = "creative-render";

const globalForBoss = globalThis as unknown as { postlyBoss?: PgBoss };

export async function getBoss() {
  if (globalForBoss.postlyBoss) return globalForBoss.postlyBoss;
  const connectionString = env("DATABASE_URL");
  if (!connectionString) throw new Error("DATABASE_URL is required for the job queue.");
  const boss = new PgBoss(connectionString);
  boss.on("error", (error) => {
    console.error("[sozal] pg-boss", error);
  });
  await boss.start();
  await boss.createQueue(PUBLISH_QUEUE);
  await boss.createQueue(AUTOPILOT_QUEUE);
  await boss.createQueue(CREATIVE_QUEUE);
  globalForBoss.postlyBoss = boss;
  return boss;
}

export async function enqueuePublish(postId: string, when: Date) {
  const boss = await getBoss();
  const id = await boss.send(
    PUBLISH_QUEUE,
    { postId },
    {
      startAfter: when,
      singletonKey: postId,
      retryLimit: 3,
      retryDelay: 20,
    },
  );
  return id;
}

export async function cancelPublish(jobId: string | null | undefined) {
  if (!jobId) return;
  try {
    const boss = await getBoss();
    await boss.cancel(PUBLISH_QUEUE, jobId);
  } catch (error) {
    console.error("[sozal] cancel job", error);
  }
}

/** Content Autopilot batches can take a long time: AI pictures, clips and video renders. */
export async function enqueueAutopilot(batchId: string) {
  const boss = await getBoss();
  return boss.send(AUTOPILOT_QUEUE, { batchId }, { singletonKey: batchId, retryLimit: 0, expireInSeconds: 12 * 60 * 60 });
}

export type CreativeJob = { postId: string; mode: "regenerate" | "GIF" | "REEL"; actorId: string };

/** Re-render a post's creative (HyperFrames/ffmpeg). One at a time: the worker takes one job per poll. */
export async function enqueueCreative(job: CreativeJob) {
  const boss = await getBoss();
  return boss.send(CREATIVE_QUEUE, job, { singletonKey: `${job.postId}:${job.mode}`, retryLimit: 0, expireInSeconds: 20 * 60 });
}
