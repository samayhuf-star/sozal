import "server-only";

import { checkAccountHealth } from "@/lib/account-health-check";
import { runDailySummary } from "@/lib/daily-summary/send";
import { registerJob } from "@/lib/jobs/orchestrator";
import { publishPost, refreshMetrics, reconcileStuckTargets, sweepDuePosts, syncPublishingPosts } from "@/lib/publishing";
import { syncStatsTracked } from "@/lib/stats/sync";
import { syncWorkspaceAccounts } from "@/lib/sync-accounts";
import { runApprovalReminders } from "@/lib/youtube/approval-reminder";
import { shareNewVideos } from "@/lib/youtube/share";

/** Job names used in JobRun.name. Keep stable: rows in the database refer to them. */
export const JOBS = {
  publishSweep: "publish-sweep",
  publishPost: "publish-post",
  publishResults: "publish-results-sync",
  reconcileTargets: "reconcile-stuck-targets",
  metricsRefresh: "metrics-refresh",
  statsSync: "stats-sync",
  healthCheck: "account-health-check",
  accountSync: "account-sync",
  autopilot: "autopilot-batch",
  creative: "creative-render",
  dailySummary: "daily-posting-summary",
  approvalReminder: "youtube-approval-reminder",
  shareVideos: "share-new-videos",
} as const;

function str(value: unknown) {
  return typeof value === "string" && value ? value : undefined;
}

/**
 * Handlers the orchestrator may run again on retry. Content Autopilot is deliberately not
 * registered: re-running a batch could create its posts twice, so it's only recorded.
 */
export function registerAllJobs() {
  registerJob(JOBS.publishSweep, async () => sweepDuePosts(), { label: "Scheduled post sweep" });
  registerJob(
    JOBS.publishPost,
    async ({ payload }) => {
      const postId = str(payload.postId);
      if (!postId) throw new Error("No post id on this job.");
      await publishPost(postId);
      return { postId };
    },
    { label: "Publish post", kind: "post", maxAttempts: 1 },
  );
  registerJob(JOBS.publishResults, async () => syncPublishingPosts(), { label: "Publish results check" });
  registerJob(JOBS.reconcileTargets, async () => ({ fixed: await reconcileStuckTargets() }), { label: "Stuck target reconcile" });
  registerJob(
    JOBS.metricsRefresh,
    async () => ({ updated: await refreshMetrics({ post: { publishedAt: { gte: new Date(Date.now() - 14 * 86_400_000) } } }) }),
    { label: "Post metrics refresh" },
  );
  registerJob(JOBS.statsSync, async ({ workspaceId }) => syncStatsTracked(workspaceId ?? undefined), { label: "Stats sync", kind: "stats" });
  registerJob(
    JOBS.healthCheck,
    async ({ workspaceId }) => checkAccountHealth({ workspaceIds: workspaceId ? [workspaceId] : undefined, force: true }),
    { label: "Connection check", kind: "accounts" },
  );
  registerJob(
    JOBS.accountSync,
    async ({ workspaceId }) => {
      if (!workspaceId) throw new Error("Account sync needs a brand.");
      return syncWorkspaceAccounts(workspaceId);
    },
    { label: "Account sync", kind: "accounts" },
  );
  registerJob(JOBS.approvalReminder, async () => runApprovalReminders(), { label: "YouTube approval reminder", kind: "email", maxAttempts: 3 });
  registerJob(JOBS.shareVideos, async () => shareNewVideos(), { label: "Share new YouTube videos", kind: "youtube" });
  registerJob(JOBS.dailySummary, async () => runDailySummary(), { label: "Daily posting summary email", kind: "email", maxAttempts: 3 });
}
