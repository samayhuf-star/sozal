import { ClipsPanel } from "@/components/clips-panel";
import { requireUser, resolveWorkspace } from "@/lib/auth";
import { clipperHealthy, type EngineClip } from "@/lib/clipper";
import { prisma } from "@/lib/db";
import { listYoutubeAccounts } from "@/lib/youtube/channel";

export const metadata = { title: "Clips" };

export const dynamic = "force-dynamic";

export default async function ClipsPage() {
  const user = await requireUser();
  const { current } = await resolveWorkspace(user.id);
  if (!current) return null;
  const [jobs, engineUp, youtubeAccounts] = await Promise.all([
    prisma.clipJob.findMany({ where: { workspaceId: current.workspaceId }, orderBy: { createdAt: "desc" }, take: 20 }),
    clipperHealthy(),
    listYoutubeAccounts(current.workspaceId).catch(() => []),
  ]);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Clips</h1>
        <p className="text-sm text-muted-foreground">
          Turn a long video into several 9:16 Shorts under 30 seconds. It finds the strongest moments, crops to vertical, adds captions, fast music, hypergraphics and a branded thumbnail.
        </p>
      </div>
      <ClipsPanel
        engineUp={engineUp}
        youtubeAccounts={youtubeAccounts}
        jobs={jobs.map((job) => ({
          id: job.id,
          sourceUrl: job.sourceUrl,
          status: job.status,
          logTail: job.logTail,
          error: job.error,
          createdAt: job.createdAt.toISOString(),
          autoThumbnail: job.autoThumbnail,
          clips: ((job.result ?? []) as unknown as EngineClip[]).map((clip) => ({
            index: clip.index,
            title: clip.title,
            description: clip.description,
            startSeconds: clip.startSeconds,
            endSeconds: clip.endSeconds,
            score: clip.score,
          })),
        }))}
      />
    </div>
  );
}
