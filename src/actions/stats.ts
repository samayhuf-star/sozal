"use server";

import { revalidatePath } from "next/cache";

import { actionError } from "@/lib/api-error";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { runTracked } from "@/lib/jobs/orchestrator";
import { consumeRateLimit } from "@/lib/limits";
import { syncStatsTracked } from "@/lib/stats/sync";

/**
 * "Refresh now" on Stats / "Sync now" on Analytics: check connections and take one reading of
 * the brand's accounts (every brand you admin on the All brands tab), at most twice an hour per brand.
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
  for (const brand of brands) {
    const allowed = await consumeRateLimit(`stats-refresh:${brand.workspaceId}`, 2, 60 * 60 * 1000);
    if (!allowed) {
      limited += 1;
      continue;
    }
    try {
      const result = await runTracked({
        name: "stats-sync",
        kind: "stats",
        workspaceId: brand.workspaceId,
        payload: { trigger: "manual" },
        rethrow: true,
        handler: () => syncStatsTracked(brand.workspaceId),
      });
      if (result) {
        accounts += result.accounts;
        ok += result.ok;
        failed += result.failed;
      }
    } catch (error) {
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
  if (limited) parts.push(`${limited} brand${limited === 1 ? "" : "s"} skipped (refreshed recently)`);
  return { ok: true as const, message: `${parts.join("; ")}.` };
}
