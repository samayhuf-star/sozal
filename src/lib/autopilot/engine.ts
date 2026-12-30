import "server-only";

import type { Prisma, SocialPlatform } from "@prisma/client";

import { AutopilotSetupError, autopilotMock, falConfigured, geminiConfigured, generateImage, generateVideoClip } from "@/lib/autopilot/ai";
import { renderGeminiVideo } from "@/lib/autopilot/gemini-video";
import { captionFor, youtubeTitle } from "@/lib/autopilot/captions";
import { loadTasteBlock } from "@/lib/autopilot/learning-data";
import { toolCaption } from "@/lib/autopilot/tool-posts";
import { makeToolContent, planToolSlots } from "@/lib/autopilot/tool-posts-run";
import { writePlan } from "@/lib/autopilot/planner";
import { renderCarousel, renderGif, renderVideo, type Look } from "@/lib/autopilot/render";
import { PRICES, type AutopilotSettings, type PlannedPost } from "@/lib/autopilot/types";
import { automaticTargetAccounts } from "@/lib/auto-targets";
import { storeApiMedia } from "@/lib/api-media";
import { writePost } from "@/lib/api-posts";
import { prisma } from "@/lib/db";
import { shiftDayKey } from "@/lib/time";
import { inferBrandType, platformVariant, selectLinks, type BrandProfile } from "@/lib/autopilot/brand-plan";
import { writeHighValuePlan } from "@/lib/autopilot/high-value";
import { ensureHashtags } from "@/lib/social-copy/generate";
import { buildCreativeSpec, hashSeed } from "@/lib/creative/spec";
import { renderCreative, renderShort } from "@/lib/creative/render";
import { buildShortSpec } from "@/lib/creative/shorts-spec";
import { loadProduct } from "@/lib/autopilot/shorts-products";
import { writeShortsPlan } from "@/lib/autopilot/shorts";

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
  /** High-value mode: caption per account (platform variant, link placement, tag limits). */
  captionFor?: (account: Account) => string;
  keepDraft?: boolean;
}) {
  // Each format goes only to the networks it was made for, and only to accounts that can take it right now.
  const media = await prisma.mediaAsset.findMany({ where: { id: { in: input.mediaIds } }, select: { kind: true } });
  const able = new Set((await automaticTargetAccounts(input.workspaceId, media.map((item) => item.kind))).map((account) => account.id));
  const accounts = input.accounts.filter((account) => able.has(account.id));
  if (accounts.length === 0) return null;
  const written = await writePost({
    workspaceId: input.workspaceId,
    authorId: input.authorId,
    title: youtubeTitle(input.post.title),
    caption: input.captionFor ? input.captionFor({ id: "", platform: "INSTAGRAM", username: "" }) : captionFor("INSTAGRAM", input.post.caption, input.post.hashtags),
    timezone: input.timezone,
    scheduledLocal: input.post.scheduledLocal,
    intent: "draft",
    accountIds: accounts.map((account) => account.id),
    overrides: input.captionFor ? accounts.map((account) => ({ accountId: account.id, caption: input.captionFor!(account) })) : overrides(accounts, input.post),
    mediaIds: input.mediaIds,
    autoApprove: true,
    keepDraft: input.keepDraft,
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
  if (settings.mode === "TOOL_OF_DAY") return makeToolPost(input);
  if (settings.mode === "ALTERNATE_30" || settings.mode === "SHORTS") return makeCreativePost(input);
  let spent = 0;
  const look: Look = { ...input.look };
  const useAi = settings.look !== "TEMPLATE" && !autopilotMock();
  // AI video without fal.ai: build the whole Reel from Gemini scene visuals (Gemini key pool) instead of a fal.ai clip.
  const geminiVideo = useAi && settings.look === "AI_VIDEO" && post.kind === "VIDEO" && !(await falConfigured());
  if (geminiVideo && !(await geminiConfigured())) {
    throw new AutopilotSetupError("AI video needs a Gemini API key in Settings > Integrations.");
  }
  if (useAi && post.imagePrompt && !geminiVideo) {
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
    let mp4: Buffer;
    if (geminiVideo) {
      const made = await renderGeminiVideo(post, look);
      mp4 = made.mp4;
      spent += made.images * PRICES.imageCents;
      await logLine(input.batchId, `Post ${post.index + 1}: Gemini AI video (${made.sources.filter((x) => x === "gemini-image").length} Gemini pictures, ${made.sources.filter((x) => x === "gemini-svg").length} Gemini art scenes, ${made.sources.filter((x) => x === "local").length} local scenes).`);
    } else {
      let clip: Buffer | null = null;
      if (settings.look === "AI_VIDEO" && !autopilotMock() && post.videoPrompt) {
        clip = await generateVideoClip(post.videoPrompt, PRICES.videoSeconds as 5);
        spent += PRICES.videoSeconds * PRICES.videoCentsPerSecond;
      }
      mp4 = await renderVideo(post.slides, look, clip);
    }
    ids.push(await draft({ ...base, accounts: input.accounts, mediaIds: [await store(input.workspaceId, `${slug}.mp4`, "video/mp4", mp4)] }));
  }
  return { postIds: ids.filter((id): id is string => Boolean(id)), spent };
}

async function brandProfile(workspaceId: string, notes: string, accounts: Account[]): Promise<BrandProfile> {
  const workspace = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId } });
  return {
    name: workspace.name,
    brandType: workspace.brandType,
    primaryUrl: workspace.primaryUrl,
    appStoreUrl: workspace.appStoreUrl,
    playStoreUrl: workspace.playStoreUrl,
    youtubeChannelUrl: workspace.youtubeChannelUrl,
    mainVideoUrl: workspace.mainVideoUrl,
    courseUrl: workspace.courseUrl,
    bookingUrl: workspace.bookingUrl,
    brandHashtags: workspace.brandHashtags,
    tagline: workspace.tagline,
    valueProps: workspace.valueProps,
    notes,
    connectedPlatforms: accounts.map((account) => account.platform),
  };
}

/**
 * High-value mode: HyperFrames/ffmpeg motion graphics (GIF on even days, Reel on odd days) with music,
 * and a caption per network (link placement and hashtag limits). Always saved as DRAFT through writePost,
 * which applies the brand's existing auto-approve rule and nothing else.
 */
async function makeCreativePost(input: {
  batchId: string;
  workspaceId: string;
  authorId: string | null;
  settings: AutopilotSettings;
  look: Look;
  accounts: Account[];
  post: PlannedPost;
}) {
  const { post, settings } = input;
  const brand = await brandProfile(input.workspaceId, settings.notes, input.accounts);
  const type = inferBrandType(brand);
  const links = post.product ? { label: post.product.name, urls: [{ label: post.product.key.startsWith("app:") ? "App Store" : "Website", url: post.product.url }] } : selectLinks(brand, type);
  const short = settings.mode === "SHORTS";
  if (short && !post.short) throw new Error(`Gemini's script did not pass the checks: ${post.error ?? "unknown reason"}`);
  const seed = hashSeed(`${brand.name}|${post.index}|${post.scheduledLocal}`);
  const product = short && post.product ? await loadProduct(post.product.key, brand.name) : null;
  const rendered = short ? await renderShort(buildShortSpec({ brand: product?.key.startsWith("app:") ? product.name : brand.name, app: product?.app, hook: post.short!.hook, scenes: post.short!.scenes, cta: post.cta, linkText: post.linkText, colors: settings.colors, logoDataUri: input.look.logo ?? null, seed })) : await renderCreative(buildCreativeSpec({
    format: post.kind === "GIF" ? "GIF" : "REEL",
    brand: brand.name,
    hook: post.hook ?? post.slides[0]?.heading ?? post.title,
    tagline: brand.tagline ?? undefined,
    scenes: post.slides.slice(1),
    cta: post.cta,
    linkText: post.linkText,
    colors: settings.colors,
    logoDataUri: input.look.logo ?? null,
    seed,
  }));
  const draftCaption = { caption: post.caption, topicTags: ensureHashtags(post.topicTags ?? post.hashtags, { brand, topic: post.topic, title: post.title, caption: post.caption }), title: post.title };
  const captionFor = (account: Account) => platformVariant(account.platform, draftCaption, brand, links).caption;
  post.firstComment = platformVariant("INSTAGRAM", draftCaption, brand, links).firstComment;

  const base = { batchId: input.batchId, workspaceId: input.workspaceId, authorId: input.authorId, timezone: settings.timezone, post, captionFor, keepDraft: short };
  const slug = `post-${String(post.index + 1).padStart(2, "0")}`;
  const ids: (string | null)[] = [];
  if (post.kind === "GIF") {
    const gifAccounts = input.accounts.filter((account) => GIF_OK.has(account.platform));
    const videoAccounts = input.accounts.filter((account) => !GIF_OK.has(account.platform));
    if (gifAccounts.length && "gif" in rendered && rendered.gif) ids.push(await draft({ ...base, accounts: gifAccounts, mediaIds: [await store(input.workspaceId, `${slug}.gif`, "image/gif", rendered.gif)] }));
    if (videoAccounts.length && rendered.mp4) ids.push(await draft({ ...base, accounts: videoAccounts, mediaIds: [await store(input.workspaceId, `${slug}-loop.mp4`, "video/mp4", rendered.mp4)] }));
  } else if (rendered.mp4) {
    ids.push(await draft({ ...base, accounts: input.accounts, mediaIds: [await store(input.workspaceId, `${slug}-reel.mp4`, "video/mp4", rendered.mp4)] }));
  }
  return { postIds: ids.filter((id): id is string => Boolean(id)), spent: 0 };
}

async function writeToolPlan(settings: AutopilotSettings): Promise<PlannedPost[]> {
  if (!settings.toolPosts) throw new Error("This batch has no tools page.");
  const slots = await planToolSlots(settings.toolPosts, settings.count);
  return slots.map((tool, index) => ({
    index,
    kind: "CAROUSEL",
    scheduledLocal: `${shiftDayKey(settings.startDate, index, settings.timezone)}T${settings.times[0]}`,
    topic: tool.pageUrl,
    title: "",
    slides: [],
    caption: "",
    hashtags: [],
    imagePrompt: "",
    videoPrompt: "",
    tool,
  }));
}

/** Tool of the day: Gemini's words, a real screenshot, and one draft that fits every connected network. */
async function makeToolPost(input: { batchId: string; workspaceId: string; authorId: string | null; settings: AutopilotSettings; accounts: Account[]; post: PlannedPost }) {
  const { post, settings } = input;
  if (!post.tool || !settings.toolPosts) throw new Error("This post has no tool page.");
  const made = await makeToolContent(post.tool);
  const caption = { name: made.name, copy: made.copy, link: post.tool.toolUrl, signUp: made.signUp, settings: settings.toolPosts };
  post.title = `Free tool of the day: ${made.name}`;
  post.caption = toolCaption("FACEBOOK", caption);
  post.pasteText = { youtubePost: toolCaption("YOUTUBE_POST", caption), community: toolCaption("COMMUNITY", caption) };
  const slug = new URL(post.tool.pageUrl).pathname.split("/").filter(Boolean).pop() ?? "tool";
  const mediaId = await store(input.workspaceId, `${slug}.png`, "image/png", made.png);
  const written = await writePost({
    workspaceId: input.workspaceId,
    authorId: input.authorId,
    title: youtubeTitle(post.title),
    caption: post.caption,
    timezone: settings.timezone,
    scheduledLocal: post.scheduledLocal,
    intent: "draft",
    autoTargets: true,
    accountIds: input.accounts.map((account) => account.id),
    overrides: input.accounts.map((account) => ({ accountId: account.id, caption: toolCaption(account.platform, caption) })),
    mediaIds: [mediaId],
  });
  if (!written.ok || !written.post) throw new Error(written.ok ? "The post was not saved." : written.error);
  await prisma.post.update({ where: { id: written.post.id }, data: { autopilotBatchId: input.batchId } });
  return { postIds: [written.post.id], spent: 0 };
}

export async function runAutopilotBatch(batchId: string) {
  const batch = await prisma.autopilotBatch.findUnique({ where: { id: batchId }, include: { workspace: true } });
  if (!batch || batch.status === "READY" || batch.status === "SCHEDULED") return;
  const settings = batch.settings as unknown as AutopilotSettings;
  try {
    const accounts = await automaticTargetAccounts(batch.workspaceId, []);
    if (accounts.length === 0) throw new AutopilotSetupError("No healthy connected account can receive automatic posts.");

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
      const taste = await loadTasteBlock(batch.workspaceId);
      const onChunk = async (done: number) => logLine(batchId, `Wrote ${done} of ${settings.count}.`);
      plan =
        settings.mode === "TOOL_OF_DAY"
          ? await writeToolPlan(settings)
          : settings.mode === "SHORTS"
          ? await writeShortsPlan({ brand: await brandProfile(batch.workspaceId, settings.notes, accounts), settings, recent: recent.map((item) => item.caption), onChunk, onNote: (line) => logLine(batchId, line) })
          : settings.mode === "ALTERNATE_30"
          ? await writeHighValuePlan({ brand: await brandProfile(batch.workspaceId, settings.notes, accounts), settings, recent: recent.map((item) => item.caption), taste, onChunk })
          : await writePlan({ brand: batch.workspace.name, settings, recent: recent.map((item) => item.caption), taste, onChunk });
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
        if (made.postIds.length === 0) throw new Error("No connected account can take this kind of post.");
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
    if (settings.mode === "TOOL_OF_DAY" && settings.toolPosts?.autoSchedule && done > 0) {
      const result = await scheduleAutopilotBatch(batchId, batch.workspaceId, batch.createdById);
      await logLine(batchId, `Scheduled ${result.scheduled} posts.`);
      // Keep the batch open when something is left to do, so "Retry failed posts" still works.
      const left = [failed ? `${failed} post${failed === 1 ? "" : "s"} could not be made.` : "", ...result.problems.slice(0, 2)].filter(Boolean);
      if (left.length) await prisma.autopilotBatch.update({ where: { id: batchId }, data: { status: "READY", error: left.join(" ") } });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 400) : "The batch failed.";
    await prisma.autopilotBatch.update({ where: { id: batchId }, data: { status: "FAILED", error: message } });
    await logLine(batchId, `Stopped: ${message}`);
  }
}

/** Turn a batch's drafts into scheduled posts. Drafts whose time has passed stay drafts. */
export async function scheduleAutopilotBatch(batchId: string, workspaceId: string, authorId: string | null) {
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
      autoTargets: true,
      // A draft keeps the networks its format was made for.
      keepTargets: true,
    });
    if (result.ok) scheduled += 1;
    else problems.push(`${post.caption.slice(0, 40)}…: ${result.error}`);
  }
  if (scheduled > 0) await prisma.autopilotBatch.update({ where: { id: batchId }, data: { status: "SCHEDULED" } });
  return { scheduled, problems };
}
