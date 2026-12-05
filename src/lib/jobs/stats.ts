import "server-only";

import type { PgBoss } from "pg-boss";

import { syncStats } from "@/lib/stats/sync";

export const STATS_QUEUE = "social-stats-weekly";
/** Every Monday 02:30 UTC (8:00 AM India time). */
export const STATS_CRON = "30 2 * * 1";

/** Weekly reading of every connected account, run by the job queue. */
export async function startStatsSchedule(boss: PgBoss) {
  await boss.createQueue(STATS_QUEUE);
  await boss.schedule(STATS_QUEUE, STATS_CRON, {}, { tz: "UTC", missed: "once" });
  await boss.work(STATS_QUEUE, async () => {
    const result = await syncStats();
    console.info("[sozal] weekly stats", result);
  });
}
