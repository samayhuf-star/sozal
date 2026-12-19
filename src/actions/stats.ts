"use server";

import { revalidatePath } from "next/cache";

import { actionError } from "@/lib/api-error";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { runTracked } from "@/lib/jobs/orchestrator";
import { consumeRateLimit } from "@/lib/limits";
import { syncStatsTracked } from "@/lib/stats/sync";
import { MANUAL_STATS_REFRESH_TOTAL_TIMEOUT_MS, MANUAL_STATS_SYNC_TIMEOUT_MS, remainingMs, TimeoutError, withTimeout } from "@/lib/timeout";

/** A manual stats run still RUNNING after this long is treated as abandoned (server restart, crash). */
const STALE_MANUAL_RUN_MS = 10 * 60_000;

/**
 * If an earlier manual sync for this brand was abandoned mid-run (its JobRun row is still RUNNING),
 * close that row so it doesn't sit as "running" forever or get retried by the sweeper later.
 * Best effort: never blocks the new sync.
 */
async function closeAbandonedManualRuns(workspaceId: string) {
  try {
    const cutoff = new Date(Date.now() - STALE_MANUAL_RUN_MS);
    await prisma.jobRun.updateMany({
      where: { name: "stats-sync", workspaceId, status: "RUNNING", startedAt: { lt: cutoff }, payload: { path: ["trigger"], equals: "manual" } },
      data: { status: "DEAD", lastError: "The manual sync was interrupted before it finished.", finishedAt: new Date(), nextRunAt: null },
    });
  } catch (error) {
    console.error("[sozal] could not close abandoned manual stats runs", error instanceof Error ? error.message : error);
  }
}

/**
 * "Refresh now" on Stats / "Sync now" on Analytics: check connections and take one reading of
 * the brand's accounts (every brand you admin on the All brands tab), at most twice an hour per brand.
 * Always returns within MANUAL_STATS_REFRESH_TOTAL_TIMEOUT_MS, so the page never waits forever.
 */
export async function refreshStatsAction() {
  const user = await requireUser();
  const { scope } = await resolveWorkspace(user.id);
  const brands = scope.filter((member) => hasRole(member.role, "ADMIN"));
  if (brands.length === 0) return actionError("FORBIDDEN", "Only a brand admin can refresh stats.", "Ask an owner or admin of this brand.");

  let accounts = 0;
  let ok = 0;
  let failed = 0;
  let limited = 0;
  const errors: string[] = [];
  const deadline = Date.now() + MANUAL_STATS_REFRESH_TOTAL_TIMEOUT_MS;
  for (const brand of brands) {
    const budget = Math.min(MANUAL_STATS_SYNC_TIMEOUT_MS, remainingMs(deadline));
    if (budget <= 0) {
      errors.push(`${brand.workspace.name}: skipped because the refresh ran out of time`);
      continue;
    }
    try {
      await closeAbandonedManualRuns(brand.workspaceId);
      const allowed = await consumeRateLimit(`stats-refresh:${brand.workspaceId}`, 2, 60 * 60 * 1000);
      if (!allowed) {
        limited += 1;
        continue;
      }
      const result = await withTimeout(
        runTracked({
          name: "stats-sync",
          kind: "stats",
          workspaceId: brand.workspaceId,
          payload: { trigger: "manual" },
          rethrow: true,
          handler: () => syncStatsTracked(brand.workspaceId),
        }),
        budget,
        `Stats sync timed out after ${Math.round(budget / 1000)}s. The networks or Post for Me were too slow; try again in a few minutes.`,
      );
      if (result) {
        accounts += result.accounts;
        ok += result.ok;
        failed += result.failed;
      }
    } catch (error) {
      if (error instanceof TimeoutError) console.error("[sozal] manual stats sync timed out", brand.workspaceId);
      errors.push(`${brand.workspace.name}: ${error instanceof Error ? error.message.slice(0, 160) : "failed"}`);
    }
  }
  revalidatePath("/dashboard/stats");
  revalidatePath("/dashboard/analytics");

  if (limited === brands.length) {
    return actionError("RATE_LIMITED", "Stats were refreshed recently.", "You can refresh each brand twice an hour. Try again later.");
  }
  if (errors.length > 0 && ok === 0) return actionError("UPSTREAM_FAILED", "Couldn't read the accounts.", errors.slice(0, 2).join(" · "));
  if (accounts === 0 && errors.length === 0) {
    return actionError("VALIDATION", brands.length === 1 ? "This brand has no connected accounts to read." : "None of these brands has connected accounts to read.", "Connect an account on the Accounts page.");
  }
  const parts = [`Read ${ok} of ${accounts} account${accounts === 1 ? "" : "s"}`];
  if (failed) parts.push(`${failed} failed`);
  if (errors.length > 0) parts.push(`${errors.length} brand${errors.length === 1 ? "" : "s"} couldn't be synced (${errors[0]})`);
  if (limited) parts.push(`${limited} brand${limited === 1 ? "" : "s"} skipped (refreshed recently)`);
  return { ok: true as const, message: `${parts.join("; ")}.` };
}
