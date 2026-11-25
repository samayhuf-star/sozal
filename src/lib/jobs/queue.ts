import "server-only";

import { PgBoss } from "pg-boss";

import { env } from "@/lib/env";

export const PUBLISH_QUEUE = "publish-post";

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
      singletonKey: `${postId}:${when.getTime()}`,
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
