import "server-only";

import type { Prisma, SocialPlatform } from "@prisma/client";

import { AutopilotSetupError, autopilotMock, generateImage, generateVideoClip } from "@/lib/autopilot/ai";
import { captionFor, youtubeTitle } from "@/lib/autopilot/captions";
import { writePlan } from "@/lib/autopilot/planner";
import { renderCarousel, renderGif, renderVideo, type Look } from "@/lib/autopilot/render";
import { PRICES, type AutopilotSettings, type PlannedPost } from "@/lib/autopilot/types";
import { storeApiMedia } from "@/lib/api-media";
import { writePost } from "@/lib/api-posts";
import { prisma } from "@/lib/db";
import { isReminderPlatform } from "@/lib/platforms";

type Account = { id: string; platform: SocialPlatform; username: string };

/** Networks that take a GIF file as is. The rest get the same loop as an MP4. */
const GIF_OK = new Set<SocialPlatform>(["X", "FACEBOOK", "PINTEREST"]);
/** Networks that show at most four pictures in one post. */
const FOUR_IMAGES = new Set<SocialPlatform>(["X", "BLUESKY"]);

async function logLine(batchId: string, line: string) {
  await prisma.autopilotBatch.update({ where: { id: batchId }, data: { log: { push: `${new Date().toISOString().slice(11, 19)} ${line}` } } });
}

async function logoDataUri(url: string | null) {
  if (!url) return null;
  if (url.startsWith("data:image/")) return url;
  if (!/^https:\/\//.test(url)) return null;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !/^image\/(png|jpeg|webp)/.test(type)) return null;
    return `data:${type};base64,${Buffer.from(await response.arrayBuffer()).toString("base64")}`;
  } catch {
    return null;
  }
}

function overrides(accounts: Account[], post: PlannedPost) {
  return accounts.map((account) => ({ accountId: account.id, caption: captionFor(account.platform, post.caption, post.hashtags) }));
}

async function store(workspaceId: string, filename: string, contentType: string, body: Buffer) {
  const stored = await storeApiMedia({ workspaceId, filename, contentType, body });
  if (!stored.ok) throw new Error(`${filename}: ${stored.error}`);
  return stored.media.id;
}

async function draft(input: {
  batchId: string;
  workspaceId: string;
  authorId: string | null;
  timezone: string;
  post: PlannedPost;
  accounts: Account[];
  mediaIds: string[];
}) {
  if (input.accounts.length === 0) return null;
  const written = await writePost({
    workspaceId: input.workspaceId,
    authorId: input.authorId,
    title: youtubeTitle(input.post.title),
    caption: captionFor("INSTAGRAM", input.post.caption, input.post.hashtags),
    timezone: input.timezone,
    scheduledLocal: input.post.scheduledLocal,
    intent: "draft",
    accountIds: input.accounts.map((account) => account.id),
    overrides: overrides(input.accounts, input.post),
    mediaIds: input.mediaIds,
  });
  if (!written.ok || !written.post) throw new Error(written.ok ? "The post was not saved." : written.error);
  await prisma.post.update({ where: { id: written.post.id }, data: { autopilotBatchId: input.batchId } });
  return written.post.id;
}

/** Make one planned post: its picture or clip, its media files, and its draft post(s). */
async function makePost(input: {
  batchId: string;
  workspaceId: string;
  authorId: string | null;
  settings: AutopilotSettings;
  look: Look;
  accounts: Account[];
  post: PlannedPost;
}) {
  const { post, settings } = input;
  let spent = 0;
  const look: Look = { ...input.look };
  const useAi = settings.look !== "TEMPLATE" && !autopilotMock();
  if (useAi && post.imagePrompt) {
    const aspect = post.kind === "VIDEO" ? "9:16" : post.kind === "GIF" ? "1:1" : "4:5";
    const image = await generateImage(`${post.imagePrompt}. Photographic, high quality, no text, no letters, no logos.`, aspect);
    spent += PRICES.imageCents;
    look.backdrop = `data:${image.contentType};base64,${image.body.toString("base64")}`;
  }

  const base = { batchId: input.batchId, workspaceId: input.workspaceId, authorId: input.authorId, timezone: settings.timezone, post };
  const ids: (string | null)[] = [];
  const slug = `post-${String(post.index + 1).padStart(2, "0")}`;

  if (post.kind === "CAROUSEL") {
    const pngs = await renderCarousel(post.slides, look);
    const mediaIds: string[] = [];
    for (const [n, png] of pngs.entries()) mediaIds.push(await store(input.workspaceId, `${slug}-slide-${n + 1}.png`, "image/png", png));
    const usable = input.accounts.filter((account) => account.platform !== "YOUTUBE");
    const four = usable.filter((account) => FOUR_IMAGES.has(account.platform));
    const rest = usable.filter((account) => !FOUR_IMAGES.has(account.platform));
    const short = mediaIds.length > 4 ? [...mediaIds.slice(0, 3), mediaIds[mediaIds.length - 1]] : mediaIds;
    ids.push(await draft({ ...base, accounts: rest, mediaIds }));
    ids.push(await draft({ ...base, accounts: four, mediaIds: short }));
  } else if (post.kind === "GIF") {
    const { gif, mp4 } = await renderGif(post.slides, look);
    const gifAccounts = input.accounts.filter((account) => GIF_OK.has(account.platform));
    const videoAccounts = input.accounts.filter((account) => !GIF_OK.has(account.platform));
    if (gifAccounts.length) ids.push(await draft({ ...base, accounts: gifAccounts, mediaIds: [await store(input.workspaceId, `${slug}.gif`, "image/gif", gif)] }));
    if (videoAccounts.length) ids.push(await draft({ ...base, accounts: videoAccounts, mediaIds: [await store(input.workspaceId, `${slug}-loop.mp4`, "video/mp4", mp4)] }));
  } else {
    let clip: Buffer | null = null;
    if (settings.look === "AI_VIDEO" && !autopilotMock() && post.videoPrompt) {
      clip = await generateVideoClip(post.videoPrompt, PRICES.videoSeconds as 5);
      spent += PRICES.videoSeconds * PRICES.videoCentsPerSecond;
    }
    const mp4 = await renderVideo(post.slides, look, clip);
    ids.push(await draft({ ...base, accounts: input.accounts, mediaIds: [await store(input.workspaceId, `${slug}.mp4`, "video/mp4", mp4)] }));
  }
  return { postIds: ids.filter((id): id is string => Boolean(id)), spent };
}

export async function runAutopilotBatch(batchId: string) {
  const batch = await prisma.autopilotBatch.findUnique({ where: { id: batchId }, include: { workspace: true } });
  if (!batch || batch.status === "READY" || batch.status === "SCHEDULED") return;
  const settings = batch.settings as unknown as AutopilotSettings;
  try {
    const accounts = (
      await prisma.socialAccount.findMany({
        where: { id: { in: settings.accountIds }, workspaceId: batch.workspaceId, health: { not: "DISCONNECTED" } },
        select: { id: true, platform: true, username: true },
      })
    ).filter((account) => !isReminderPlatform(account.platform));
    if (accounts.length === 0) throw new AutopilotSetupError("None of the chosen accounts is still connected.");

    let plan = (batch.plan as unknown as PlannedPost[] | null) ?? null;
    if (!plan || plan.length === 0) {
      await prisma.autopilotBatch.update({ where: { id: batchId }, data: { status: "PLANNING", error: null } });
      await logLine(batchId, `Writing ${settings.count} posts.`);
      const recent = await prisma.post.findMany({
        where: { workspaceId: batch.workspaceId, caption: { not: "" } },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: { caption: true },
      });
      plan = await writePlan({
        brand: batch.workspace.name,
        settings,
        recent: recent.map((item) => item.caption),
        onChunk: async (done) => logLine(batchId, `Wrote ${done} of ${settings.count}.`),
      });
      await prisma.autopilotBatch.update({
        where: { id: batchId },
        data: { plan: plan as unknown as Prisma.InputJsonValue, total: plan.length },
      });
    }

    await prisma.autopilotBatch.update({ where: { id: batchId }, data: { status: "RENDERING" } });
    const look: Look = { brand: batch.workspace.name, colors: settings.colors, logo: await logoDataUri(batch.workspace.logoUrl) };
    let spent = batch.spentCents;
    let done = plan.filter((item) => item.status === "done").length;
    for (const post of plan) {
      if (post.status === "done") continue;
      try {
        const made = await makePost({ batchId, workspaceId: batch.workspaceId, authorId: batch.createdById, settings, look, accounts, post });
        post.postIds = made.postIds;
        post.status = "done";
        post.error = undefined;
        spent += made.spent;
        done += 1;
      } catch (error) {
        if (error instanceof AutopilotSetupError) throw error;
        post.status = "error";
        post.error = error instanceof Error ? error.message.slice(0, 300) : "Could not make this post.";
        await logLine(batchId, `Post ${post.index + 1}: ${post.error}`);
      }
      await prisma.autopilotBatch.update({
        where: { id: batchId },
        data: { plan: plan as unknown as Prisma.InputJsonValue, done, spentCents: Math.round(spent) },
      });
    }
    const failed = plan.filter((item) => item.status === "error").length;
    await prisma.autopilotBatch.update({ where: { id: batchId }, data: { status: "READY", error: failed ? `${failed} post${failed === 1 ? "" : "s"} could not be made.` : null } });
    await logLine(batchId, `Ready: ${done} posts saved as drafts.`);
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 400) : "The batch failed.";
    await prisma.autopilotBatch.update({ where: { id: batchId }, data: { status: "FAILED", error: message } });
    await logLine(batchId, `Stopped: ${message}`);
  }
}

/** Turn a batch's drafts into scheduled posts. Drafts whose time has passed stay drafts. */
export async function scheduleAutopilotBatch(batchId: string, workspaceId: string, authorId: string) {
  const posts = await prisma.post.findMany({
    where: { autopilotBatchId: batchId, workspaceId, status: "DRAFT" },
    include: { targets: true, media: { orderBy: { sortOrder: "asc" } } },
    orderBy: { scheduledAt: "asc" },
  });
  let scheduled = 0;
  const problems: string[] = [];
  for (const post of posts) {
    if (!post.scheduledAt || post.scheduledAt.getTime() < Date.now() + 2 * 60_000) {
      problems.push(`${post.caption.slice(0, 40)}…: its time has passed.`);
      continue;
    }
    const result = await writePost({
      workspaceId,
      authorId,
      postId: post.id,
      title: post.title ?? undefined,
      caption: post.caption,
      timezone: post.timezone,
      scheduledAt: post.scheduledAt.toISOString(),
      intent: "schedule",
      accountIds: post.targets.map((target) => target.socialAccountId),
      overrides: post.targets.filter((target) => target.captionOverride).map((target) => ({ accountId: target.socialAccountId, caption: target.captionOverride! })),
      mediaIds: post.media.map((item) => item.mediaAssetId),
    });
    if (result.ok) scheduled += 1;
    else problems.push(`${post.caption.slice(0, 40)}…: ${result.error}`);
  }
  if (scheduled > 0) await prisma.autopilotBatch.update({ where: { id: batchId }, data: { status: "SCHEDULED" } });
  return { scheduled, problems };
}
