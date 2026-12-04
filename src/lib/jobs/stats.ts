import "server-only";

import type { PgBoss } from "pg-boss";

import { checkAccountHealth } from "@/lib/account-health-check";
import { JOBS } from "@/lib/jobs/handlers";
import { runTracked, sweepJobRuns } from "@/lib/jobs/orchestrator";
import { syncStatsTracked } from "@/lib/stats/sync";

export const STATS_QUEUE = "social-stats-weekly";
/** Every Monday 02:30 UTC (8:00 AM India time). */
export const STATS_CRON = "30 2 * * 1";

export const HEALTH_QUEUE = "account-health-daily";
/** Every day 03:00 UTC: one Post for Me call covers every network's connection/token status. */
export const HEALTH_CRON = "0 3 * * *";

export const JOB_SWEEP_QUEUE = "job-orchestrator-sweep";
export const JOB_SWEEP_CRON = "* * * * *";

/** Weekly stats reading, daily connection check and the per-minute JobRun sweeper, run by pg-boss. */
export async function startStatsSchedule(boss: PgBoss) {
  await boss.createQueue(STATS_QUEUE);
  await boss.schedule(STATS_QUEUE, STATS_CRON, {}, { tz: "UTC", missed: "once" });
  await boss.work(STATS_QUEUE, async () => {
    const result = await runTracked({ name: JOBS.statsSync, kind: "stats", handler: () => syncStatsTracked() });
    console.info("[sozal] weekly stats", result);
  });

  await boss.createQueue(HEALTH_QUEUE);
  await boss.schedule(HEALTH_QUEUE, HEALTH_CRON, {}, { tz: "UTC", missed: "once" });
  await boss.work(HEALTH_QUEUE, async () => {
    await runTracked({ name: JOBS.healthCheck, kind: "accounts", handler: () => checkAccountHealth({ force: true }) });
  });

  await boss.createQueue(JOB_SWEEP_QUEUE);
  await boss.schedule(JOB_SWEEP_QUEUE, JOB_SWEEP_CRON, {}, { tz: "UTC" });
  await boss.work(JOB_SWEEP_QUEUE, async () => {
    await sweepJobRuns().catch((error) => console.error("[sozal] job sweep", error));
  });
}
