import type { Metadata } from "next";
import Link from "next/link";

import { YoutubeScheduleView, type YoutubeScheduleItem } from "@/components/youtube-schedule-view";
import { InlineError } from "@/components/inline-error";
import { requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { load } from "@/lib/load";
import { loadSchedule } from "@/lib/youtube/channel";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
export const metadata: Metadata = { title: "YouTube Schedule" };

const MAX_DAYS = 30;

export default async function YoutubeSchedulePage() {
  const user = await requireUser();
  const { scope, memberships } = await resolveWorkspace(user.id);
  const names = new Map(memberships.map((member) => [member.workspaceId, member.workspace.name]));

  const loaded = await load("YouTube schedule", async () => {
    // Brands in the current view that have a connected YouTube channel; if none, every brand the user belongs to.
    const withYoutube = async (ids: string[]) => (await prisma.socialAccount.findMany({
      where: { workspaceId: { in: ids }, platform: "YOUTUBE", disconnectedAt: null },
      select: { workspaceId: true },
      distinct: ["workspaceId"],
    })).map((row) => row.workspaceId);
    let ids = await withYoutube(scope.map((member) => member.workspaceId));
    let widened = false;
    if (ids.length === 0) {
      ids = await withYoutube(memberships.map((member) => member.workspaceId));
      widened = ids.length > 0;
    }
    const until = new Date();
    until.setDate(until.getDate() + MAX_DAYS);
    const items: YoutubeScheduleItem[] = [];
    for (const workspaceId of ids) {
      const { upcoming } = await loadSchedule(workspaceId, { until });
      for (const item of upcoming) items.push({ ...item, brand: names.get(workspaceId) ?? "Brand" });
    }
    items.sort((a, b) => (a.scheduledAt ?? "").localeCompare(b.scheduledAt ?? ""));
    return { items, connected: ids.length > 0, widened };
  });

  if (!loaded.ok) {
    return (
      <div className="space-y-6">
        <h1 className="text-[28px] font-semibold tracking-[-0.02em]">YouTube Schedule</h1>
        <InlineError title="Couldn't load the YouTube schedule" message={loaded.message} hint={loaded.hint ?? "Try again in a moment."} reference={loaded.reference} retryHref="/dashboard/youtube-schedule" />
      </div>
    );
  }
  if (!loaded.data.connected) {
    return (
      <div className="rounded-xl border border-border bg-card p-8 text-center">
        <h1 className="text-lg font-semibold text-foreground">YouTube Schedule</h1>
        <p className="mt-2 text-sm text-ink-secondary">Connect a YouTube channel to see your scheduled episodes here.</p>
        <Link href="/dashboard/accounts" className="mt-4 inline-block rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary-hover">Connect YouTube</Link>
      </div>
    );
  }
  return <YoutubeScheduleView items={loaded.data.items} widened={loaded.data.widened} nowIso={new Date().toISOString()} />;
}
