import type { Metadata } from "next";

import { ApprovalsView } from "@/components/approvals-view";
import { requireUser, resolveWorkspace, userIsAdmin } from "@/lib/auth";
import { loadPendingApprovals } from "@/lib/youtube/approval-items";
import { APPROVAL_WINDOW_DAYS, groupByDay } from "@/lib/youtube/approval-window";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
export const metadata: Metadata = { title: "Approve next 10 days" };

export default async function ApprovalsPage() {
  const user = await requireUser();
  if (!userIsAdmin(user)) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-border bg-card p-6 text-sm text-ink-secondary">
        Only Samay can approve YouTube videos.
      </div>
    );
  }
  const { memberships } = await resolveWorkspace(user.id);
  const timeZone = memberships[0]?.workspace.timezone || "Asia/Kolkata";
  const now = new Date();
  const items = await loadPendingApprovals(now).catch(() => null);
  const days = items ? groupByDay(items, timeZone) : [];
  return <ApprovalsView days={days} failed={items === null} timeZone={timeZone} windowDays={APPROVAL_WINDOW_DAYS} />;
}
