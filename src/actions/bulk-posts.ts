"use server";

import { revalidatePath } from "next/cache";

import { actionError, safeAction } from "@/lib/api-error";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { bulkRequestSchema, type BulkRequest } from "@/lib/bulk-posts";
import { runBulk, type BulkResult } from "@/lib/bulk-posts-exec";

/**
 * Bulk change for the signed-in user: reschedule, move to draft, edit, schedule drafts.
 * Works on any brand where the user is an editor or above (including the All brands view).
 * `requireUser` enforces the email allowlist, suspension and session checks.
 */
export async function bulkUpdatePosts(input: unknown) {
  return safeAction("bulkUpdatePosts", async () => {
    const parsed = bulkRequestSchema.safeParse(input);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return actionError("VALIDATION", first ? `${first.path.join(".") || "input"}: ${first.message}` : "The request is not valid.");
    }
    const request: BulkRequest = parsed.data;
    const user = await requireUser();
    const { memberships } = await resolveWorkspace(user.id);
    const editable = memberships.filter((member) => hasRole(member.role, "EDITOR")).map((member) => member.workspaceId);
    if (editable.length === 0) return actionError("FORBIDDEN", "You have view-only access.", "Ask an owner for editor access.");
    const result: BulkResult = await runBulk(request, { userId: user.id, source: "ui", workspaceIds: editable });
    if (!request.dryRun) {
      for (const path of ["/dashboard", "/dashboard/calendar", "/dashboard/upcoming", "/dashboard/history"]) revalidatePath(path);
    }
    return { ok: true as const, ...result };
  });
}
