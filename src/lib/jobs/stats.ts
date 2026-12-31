import "server-only";

import type { PgBoss } from "pg-boss";

import { checkAccountHealth } from "@/lib/account-health-check";
import { SUMMARY_CRON, SUMMARY_QUEUE } from "@/lib/daily-summary/format";
import { runDailySummary } from "@/lib/daily-summary/send";
import { JOBS } from "@/lib/jobs/handlers";
import { runTracked, sweepJobRuns } from "@/lib/jobs/orchestrator";
import { syncStatsTracked } from "@/lib/stats/sync";
import { runApprovalReminders } from "@/lib/youtube/approval-reminder";
import { REMINDER_CRON, REMINDER_QUEUE } from "@/lib/youtube/approval-window";
import { syncAllChannels } from "@/lib/youtube/channels";
import { shareNewVideos } from "@/lib/youtube/share";

export const STATS_QUEUE = "social-stats-daily";
/** Every day 02:30 UTC (8:00 AM India time). Was weekly (Mondays only), which left Stats up to 7 days stale. */
export const STATS_CRON = "30 2 * * *";
/** The old weekly schedule. Unscheduled on every boot so only the daily one fires. */
export const LEGACY_STATS_QUEUE = "social-stats-weekly";

export const HEALTH_QUEUE = "account-health-daily";
/** Every day 03:00 UTC: one Post for Me call covers every network's connection/token status. */
export const HEALTH_CRON = "0 3 * * *";

/** Every 10 minutes: new long videos on channels with link sharing on. */
export const SHARE_QUEUE = "youtube-share-new-videos";
export const SHARE_CRON = "*/10 * * * *";

/** Every day 18:10 UTC (11:40 PM India time): the end-of-day reading that tomorrow's My Channels arrows compare with. */
export const CHANNEL_DAILY_QUEUE = "youtube-channel-daily";
export const CHANNEL_DAILY_CRON = "10 18 * * *";
const CHANNEL_DAILY_BUDGET_MS = 10 * 60_000;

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

  // Hourly; the handler only acts for approvers whose workspace-local time is 09:00, once per local day, and skips when nothing is pending.
  await boss.createQueue(REMINDER_QUEUE);
  await boss.schedule(REMINDER_QUEUE, REMINDER_CRON, {}, { tz: "UTC", missed: "once" });
  await boss.work(REMINDER_QUEUE, async () => {
    const result = await runTracked({ name: JOBS.approvalReminder, kind: "email", handler: () => runApprovalReminders(), isNoop: (r) => r.reminders === 0 && r.warnings === 0 });
    console.info("[sozal] youtube approval reminder", result);
  });

  await boss.createQueue(SHARE_QUEUE);
  await boss.schedule(SHARE_QUEUE, SHARE_CRON, {}, { tz: "UTC" });
  await boss.work(SHARE_QUEUE, async () => {
    await runTracked({ name: JOBS.shareVideos, kind: "youtube", handler: () => shareNewVideos(), isNoop: (r) => r.shared === 0 && r.skipped === 0 });
  });

  await boss.createQueue(CHANNEL_DAILY_QUEUE);
  await boss.schedule(CHANNEL_DAILY_QUEUE, CHANNEL_DAILY_CRON, {}, { tz: "UTC" });
  await boss.work(CHANNEL_DAILY_QUEUE, async () => {
    await runTracked({
      name: JOBS.channelDaily,
      kind: "stats",
      maxAttempts: 1,
      handler: async () => {
        const results = await syncAllChannels(Date.now() + CHANNEL_DAILY_BUDGET_MS);
        return { synced: results.filter((r) => r.connected).length, failed: results.filter((r) => r.error || r.skipped).length };
      },
    });
  });

  await boss.createQueue(JOB_SWEEP_QUEUE);
  await boss.schedule(JOB_SWEEP_QUEUE, JOB_SWEEP_CRON, {}, { tz: "UTC" });
  await boss.work(JOB_SWEEP_QUEUE, async () => {
    await sweepJobRuns().catch((error) => console.error("[sozal] job sweep", error));
  });
}
