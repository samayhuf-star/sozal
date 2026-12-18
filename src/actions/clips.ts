"use server";

import { revalidatePath } from "next/cache";

import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { clipperHealthy, downloadClip, engineStatus, startEngineJob, type EngineClip } from "@/lib/clipper";
import { prisma } from "@/lib/db";
import { storeApiMedia } from "@/lib/api-media";
import { clipCopyInput, clipDraftFields } from "@/lib/social-copy/clip";
import { generateSocialCopy } from "@/lib/social-copy/generate";

async function editorContext() {
  const user = await requireUser();
  const { current } = await resolveWorkspace(user.id);
  if (!current) return { error: "Create a brand first." as const };
  if (!hasRole(current.role, "EDITOR")) return { error: "You have view-only access to this brand." as const };
  return { user, current };
}

function clamp(value: number, min: number, max: number, fallback: number) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
}

export async function createClipJob(input: { url: string; targetClips: number; minSeconds: number; maxSeconds: number; captions: boolean }) {
  const context = await editorContext();
  if ("error" in context) return { ok: false as const, error: context.error };
  const { user, current } = context;

  let url: URL;
  try {
    url = new URL(input.url.trim());
  } catch {
    return { ok: false as const, error: "Paste a full video link, like https://youtube.com/watch?v=..." };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false as const, error: "The link must start with http or https." };

  const targetClips = clamp(input.targetClips, 1, 15, 5);
  const minSeconds = clamp(input.minSeconds, 10, 90, 20);
  const maxSeconds = Math.max(minSeconds + 5, clamp(input.maxSeconds, 15, 180, 60));

  if (!(await clipperHealthy())) {
    return { ok: false as const, error: "The clip engine is offline. Start it on the server first (ops/clipper/README.md)." };
  }
  const started = await startEngineJob({ url: url.toString(), targetClips, minSeconds, maxSeconds, captions: input.captions });
  if (!started.ok) return { ok: false as const, error: started.error };

  const job = await prisma.clipJob.create({
    data: {
      workspaceId: current.workspaceId,
      createdById: user.id,
      sourceUrl: url.toString(),
      engineJobId: started.jobId,
      status: "processing",
      targetClips,
      minSeconds,
      maxSeconds,
      captions: input.captions,
    },
  });
  revalidatePath("/dashboard/clips");
  return { ok: true as const, id: job.id };
}

/** Poll the engine for a job and store its latest state. Safe to call repeatedly. */
export async function refreshClipJob(jobId: string) {
  const user = await requireUser();
  const { current } = await resolveWorkspace(user.id);
  if (!current) return null;
  const job = await prisma.clipJob.findFirst({ where: { id: jobId, workspaceId: current.workspaceId } });
  if (!job) return null;
  if (!job.engineJobId || job.status === "completed" || job.status === "failed") return job;

  const state = await engineStatus(job.engineJobId);
  if (!state) return job;
  return prisma.clipJob.update({
    where: { id: job.id },
    data: {
      status: state.status,
      logTail: state.logTail || null,
      error: state.error ?? null,
      result: state.status === "completed" ? (state.clips as unknown as object) : undefined,
    },
  });
}

/** Copy one finished clip into the brand's media library so it can be scheduled. */
export async function importClip(jobId: string, clipIndex: number) {
  const context = await editorContext();
  if ("error" in context) return { ok: false as const, error: context.error };
  const { current } = context;
  const job = await prisma.clipJob.findFirst({ where: { id: jobId, workspaceId: current.workspaceId } });
  const clips = (job?.result ?? []) as unknown as EngineClip[];
  const clip = clips[clipIndex];
  if (!job || !clip) return { ok: false as const, error: "That clip was not found." };

  const body = await downloadClip(clip.videoPath);
  if (!body) return { ok: false as const, error: "Could not fetch the clip from the engine." };
  const safe = clip.title.replace(/[^\w\- ]+/g, "").trim().slice(0, 60) || `clip-${clipIndex + 1}`;
  const stored = await storeApiMedia({ workspaceId: current.workspaceId, filename: `${safe}.mp4`, contentType: "video/mp4", body });
  if (!stored.ok) return { ok: false as const, error: stored.error };
  return { ok: true as const, mediaId: stored.media.id };
}

/** Import a clip and open it as a draft post, ready to pick accounts and a time. */
export async function draftFromClip(jobId: string, clipIndex: number) {
  const context = await editorContext();
  if ("error" in context) return { ok: false as const, error: context.error };
  const { user, current } = context;
  const imported = await importClip(jobId, clipIndex);
  if (!imported.ok) return imported;

  const job = await prisma.clipJob.findFirst({ where: { id: jobId, workspaceId: current.workspaceId } });
  const clip = ((job?.result ?? []) as unknown as EngineClip[])[clipIndex];
  // Relevant description + 7-8 hashtags. generateSocialCopy never throws: on AI trouble it returns the clip's own
  // description with brand/keyword tags.
  const workspace = await prisma.workspace.findUnique({ where: { id: current.workspaceId } });
  const copy = await generateSocialCopy(clipCopyInput({ ...(workspace ?? { name: current.workspace.name }), notes: "" }, clip));
  const fields = clipDraftFields(clip, copy);
  const post = await prisma.post.create({
    data: {
      workspaceId: current.workspaceId,
      authorId: user.id,
      title: fields.title,
      caption: fields.caption,
      status: "DRAFT",
      timezone: current.workspace.timezone,
      media: { create: { mediaAssetId: imported.mediaId, sortOrder: 0 } },
    },
  });
  revalidatePath("/dashboard");
  return { ok: true as const, postId: post.id };
}
