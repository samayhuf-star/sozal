import type { Metadata } from "next";

import { YoutubeScheduleView, type YoutubeScheduleItem } from "@/components/youtube-schedule-view";
import { requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { load } from "@/lib/load";
import { loadSchedule } from "@/lib/youtube/channel";
import { getYoutubeEpisodes } from "@/lib/youtube/episode-feed";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
export const metadata: Metadata = { title: "YouTube Schedule" };

const MAX_DAYS = 30;

export default async function YoutubeSchedulePage() {
  const user = await requireUser();
  const { scope, memberships } = await resolveWorkspace(user.id);
  const names = new Map(memberships.map((member) => [member.workspaceId, member.workspace.name]));

  const episodes = await getYoutubeEpisodes();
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

  // The episode feed does not depend on the database, so a failed Sozal lookup only empties the second section.
  const items = loaded.ok ? loaded.data.items : [];
  const widened = loaded.ok ? loaded.data.widened : false;
  return <YoutubeScheduleView episodes={episodes} items={items} widened={widened} nowIso={new Date().toISOString()} />;
}
