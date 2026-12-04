"use server";

import { revalidatePath } from "next/cache";

import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { consumeRateLimit } from "@/lib/limits";
import { syncStats } from "@/lib/stats/sync";

/** "Refresh now" on the Stats page: one reading of this brand's accounts, at most twice an hour. */
export async function refreshStatsAction() {
  const user = await requireUser();
  const { current } = await resolveWorkspace(user.id);
  if (!current || !hasRole(current.role, "ADMIN")) return { ok: false as const, error: "Only an admin can refresh stats." };
  const allowed = await consumeRateLimit(`stats-refresh:${current.workspaceId}`, 2, 60 * 60 * 1000);
  if (!allowed) return { ok: false as const, error: "Stats were refreshed recently. Try again within the hour." };
  const result = await syncStats(current.workspaceId);
  revalidatePath("/dashboard/stats");
  revalidatePath("/dashboard/analytics");
  if (result.accounts === 0) return { ok: false as const, error: "This brand has no connected accounts to read." };
  return { ok: true as const, message: `Read ${result.ok} of ${result.accounts} accounts${result.failed ? `; ${result.failed} failed` : ""}.` };
}
