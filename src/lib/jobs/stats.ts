import "server-only";

import type { PgBoss } from "pg-boss";

import { checkAccountHealth } from "@/lib/account-health-check";
import { SUMMARY_CRON, SUMMARY_QUEUE } from "@/lib/daily-summary/format";
import { runDailySummary } from "@/lib/daily-summary/send";
import { JOBS } from "@/lib/jobs/handlers";
import { runTracked, sweepJobRuns } from "@/lib/jobs/orchestrator";
import { syncStatsTracked } from "@/lib/stats/sync";

export const STATS_QUEUE = "social-stats-daily";
/** Every day 02:30 UTC (8:00 AM India time). Was weekly (Mondays only), which left Stats up to 7 days stale. */
export const STATS_CRON = "30 2 * * *";
/** The old weekly schedule. Unscheduled on every boot so only the daily one fires. */
export const LEGACY_STATS_QUEUE = "social-stats-weekly";

export const HEALTH_QUEUE = "account-health-daily";
/** Every day 03:00 UTC: one Post for Me call covers every network's connection/token status. */
export const HEALTH_CRON = "0 3 * * *";

export const JOB_SWEEP_QUEUE = "job-orchestrator-sweep";
export const JOB_SWEEP_CRON = "* * * * *";

/** Daily stats reading, daily connection check and the per-minute JobRun sweeper, run by pg-boss. */
export async function startStatsSchedule(boss: PgBoss) {
  // Remove the old weekly schedule (idempotent: a no-op once it is gone). Never fails boot.
  await boss.unschedule(LEGACY_STATS_QUEUE).catch((error) => console.warn("[sozal] legacy weekly stats schedule not removed", error instanceof Error ? error.message : error));
  await boss.createQueue(STATS_QUEUE);
  await boss.schedule(STATS_QUEUE, STATS_CRON, {}, { tz: "UTC", missed: "once" });
  await boss.work(STATS_QUEUE, async () => {
    const result = await runTracked({ name: JOBS.statsSync, kind: "stats", handler: () => syncStatsTracked() });
    console.info("[sozal] daily stats", result);
  });

  await boss.createQueue(HEALTH_QUEUE);
  await boss.schedule(HEALTH_QUEUE, HEALTH_CRON, {}, { tz: "UTC", missed: "once" });
  await boss.work(HEALTH_QUEUE, async () => {
    await runTracked({ name: JOBS.healthCheck, kind: "accounts", handler: () => checkAccountHealth({ force: true }) });
  });

  // 03:00 UTC = 9:00 AM BDT, after the stats sync. runDailySummary dedupes per BDT date and checks the toggle at send time.
  await boss.createQueue(SUMMARY_QUEUE);
  await boss.schedule(SUMMARY_QUEUE, SUMMARY_CRON, {}, { tz: "UTC", missed: "once" });
  await boss.work(SUMMARY_QUEUE, async () => {
    const result = await runTracked({ name: JOBS.dailySummary, kind: "email", handler: () => runDailySummary() });
    console.info("[sozal] daily summary", result);
  });

  await boss.createQueue(JOB_SWEEP_QUEUE);
  await boss.schedule(JOB_SWEEP_QUEUE, JOB_SWEEP_CRON, {}, { tz: "UTC" });
  await boss.work(JOB_SWEEP_QUEUE, async () => {
    await sweepJobRuns().catch((error) => console.error("[sozal] job sweep", error));
  });
}
