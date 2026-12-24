import { AutopilotTasteCard } from "@/components/autopilot-taste-card";
import { loadTasteProfile } from "@/lib/autopilot/learning-data";
import { ToolPostsCard } from "@/components/tool-posts-card";
import { AutopilotPanel, type BatchView } from "@/components/autopilot-panel";
import type { AutopilotSettings, PlannedPost } from "@/lib/autopilot/types";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ollamaReady } from "@/lib/autopilot/ai";
import { env } from "@/lib/env";
import { parseGeminiKeys } from "@/lib/gemini-keys";
import { isReminderPlatform } from "@/lib/platforms";
import { loadSettings } from "@/lib/settings";
import { dayKey, formatInZone, shiftDayKey } from "@/lib/time";

export const metadata = { title: "Content Autopilot" };

export const dynamic = "force-dynamic";

export default async function AutopilotPage() {
  const user = await requireUser();
  const { current } = await resolveWorkspace(user.id);
  if (!current) return null;
  await loadSettings();
  const zone = current.workspace.timezone;

  const accounts = await prisma.socialAccount.findMany({
    where: { workspaceId: current.workspaceId, health: { not: "DISCONNECTED" } },
    orderBy: [{ platform: "asc" }, { username: "asc" }],
  });
  const batches = await prisma.autopilotBatch.findMany({
    where: { workspaceId: current.workspaceId },
    orderBy: { createdAt: "desc" },
    take: 8,
    include: {
      posts: {
        orderBy: { scheduledAt: "asc" },
        include: {
          media: { orderBy: { sortOrder: "asc" }, take: 1, include: { mediaAsset: true } },
          targets: { include: { socialAccount: true } },
        },
      },
    },
  });

  const views: BatchView[] = batches.map((batch) => {
    const settings = batch.settings as unknown as AutopilotSettings;
    const plan = (batch.plan as unknown as PlannedPost[] | null) ?? [];
    return {
      id: batch.id,
      status: batch.status,
      createdAt: formatInZone(batch.createdAt, zone),
      total: batch.total,
      done: batch.done,
      estCents: batch.estCents,
      spentCents: batch.spentCents,
      error: batch.error,
      log: batch.log.slice(-6),
      summary: settings.mode === "TOOL_OF_DAY"
        ? `Tool of the day · ${batch.total} posts from ${settings.startDate} at ${settings.times[0]} · ${settings.toolPosts?.sourceUrl ?? ""}`
        : `${settings.count} posts from ${settings.startDate}, ${settings.perDay} a day · ${settings.kinds.join(", ").toLowerCase()} · ${settings.look.replace("_", " ").toLowerCase()}`,
      failedItems: plan.filter((item) => item.status === "error").map((item) => ({ index: item.index + 1, error: item.error ?? "" })),
      posts: batch.posts.map((post) => ({
        id: post.id,
        status: post.status,
        when: post.scheduledAt ? formatInZone(post.scheduledAt, zone) : "No time",
        caption: post.caption,
        thumb: post.media[0]?.mediaAsset.publicUrl ?? null,
        thumbKind: post.media[0]?.mediaAsset.kind ?? null,
        mediaCount: post.media.length,
        pasteText: plan.find((item) => item.postIds?.includes(post.id))?.pasteText ?? null,
        networks: post.targets.map((target) => ({
          platform: target.socialAccount.platform,
          username: target.socialAccount.username,
          caption: target.captionOverride ?? post.caption,
        })),
      })),
    };
  });

  const taste = await loadTasteProfile(current.workspaceId).catch(() => null);
  const today = dayKey(new Date(), zone);
  return (
    <>
    {taste ? <AutopilotTasteCard brand={current.workspace.name} profile={taste} /> : null}
    {hasRole(current.role, "EDITOR") ? (
      <ToolPostsCard
        brand={current.workspace.name}
        timezone={zone}
        minStart={today}
        defaultStart={shiftDayKey(today, 1, zone)}
        defaultYoutube={current.workspace.youtubeChannelUrl ?? "https://www.youtube.com/@buildwithsamay"}
        geminiReady={parseGeminiKeys(env("GEMINI_API_KEY"), env("GEMINI_API_KEYS")).length > 0 || process.env.AUTOPILOT_MOCK === "1"}
        running={views.some((view) => ["QUEUED", "PLANNING", "RENDERING"].includes(view.status))}
      />
    ) : null}
    <AutopilotPanel
      brand={current.workspace.name}
      canEdit={hasRole(current.role, "EDITOR")}
      defaultStart={shiftDayKey(today, 1, zone)}
      minStart={today}
      timezone={zone}
      keys={{
        gemini: parseGeminiKeys(env("GEMINI_API_KEY"), env("GEMINI_API_KEYS")).length > 0,
        fal: Boolean(env("FAL_KEY")),
        ollama: await ollamaReady(),
        mock: process.env.AUTOPILOT_MOCK === "1",
      }}
      accounts={accounts
        .filter((account) => !isReminderPlatform(account.platform))
        .map((account) => ({ id: account.id, platform: account.platform, username: account.username }))}
      batches={views}
    />
    </>
  );
}
