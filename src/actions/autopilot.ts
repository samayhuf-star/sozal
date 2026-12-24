"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";

import { runAutopilotBatch, scheduleAutopilotBatch } from "@/lib/autopilot/engine";
import { estimateCents, type AutopilotKind, type AutopilotLook, type AutopilotSettings, type CaptionProvider } from "@/lib/autopilot/types";
import { startShortsBatch } from "@/lib/autopilot/shorts";
import { publicHttpsUrl } from "@/lib/autopilot/tool-posts";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { autopilotMock, falConfigured, geminiConfigured } from "@/lib/autopilot/ai";
import { enqueueAutopilot } from "@/lib/jobs/queue";
import { isReminderPlatform } from "@/lib/platforms";
import { dayKey } from "@/lib/time";

const KINDS = new Set<AutopilotKind>(["CAROUSEL", "GIF", "VIDEO"]);
const LOOKS = new Set<AutopilotLook>(["TEMPLATE", "AI_IMAGES", "AI_VIDEO"]);
const PROVIDERS = new Set<CaptionProvider>(["OLLAMA", "GEMINI"]);
const HEX = /^#[0-9a-fA-F]{6}$/;

async function editor() {
  const user = await requireUser();
  const { current } = await resolveWorkspace(user.id);
  if (!current) return { error: "Create a brand first." as const };
  if (!hasRole(current.role, "EDITOR")) return { error: "You have view-only access to this brand." as const };
  return { user, current };
}

function startJob(batchId: string) {
  enqueueAutopilot(batchId).catch((error) => {
    console.error("[sozal] autopilot queue unavailable, running inline", error);
    void runAutopilotBatch(batchId);
  });
}

export async function createAutopilotBatch(input: {
  count: number;
  startDate: string;
  perDay: number;
  times: string[];
  kinds: string[];
  look: string;
  accountIds: string[];
  notes: string;
  colors: { background: string; accent: string; text: string };
  captionProvider?: string;
  /** "ALTERNATE_30": 30 days, strict GIF/Reel alternation, one post a day. */
  mode?: string;
}) {
  const context = await editor();
  if ("error" in context) return { ok: false as const, error: context.error };
  const { user, current } = context;
  const timezone = current.workspace.timezone;

  if (input.mode === "SHORTS") {
    const made = await startShortsBatch({ workspaceId: current.workspaceId, userId: user.id, count: input.count, startDate: input.startDate, time: input.times[0], notes: input.notes, colors: input.colors });
    revalidatePath("/dashboard/autopilot");
    return made.ok ? { ok: true as const, batchId: made.batchId } : { ok: false as const, error: made.error };
  }
  const alternate = input.mode === "ALTERNATE_30";
  const count = alternate ? 30 : Math.round(Number(input.count));
  if (!Number.isFinite(count) || count < 1 || count > 90) return { ok: false as const, error: "Pick between 1 and 90 posts." };
  const perDay = alternate ? 1 : Math.round(Number(input.perDay));
  if (![1, 2, 3].includes(perDay)) return { ok: false as const, error: "Pick 1, 2 or 3 posts a day." };
  const times = input.times.slice(0, perDay);
  if (times.length !== perDay || times.some((time) => !/^\d{2}:\d{2}$/.test(time))) return { ok: false as const, error: "Pick a time for each daily post." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate)) return { ok: false as const, error: "Pick a start date." };
  if (input.startDate < dayKey(new Date(), timezone)) return { ok: false as const, error: "The start date has passed." };
  const kinds = alternate ? (["GIF", "VIDEO"] as AutopilotKind[]) : Array.from(new Set(input.kinds)).filter((kind): kind is AutopilotKind => KINDS.has(kind as AutopilotKind));
  if (kinds.length === 0) return { ok: false as const, error: "Pick at least one post type." };
  if (!LOOKS.has(input.look as AutopilotLook)) return { ok: false as const, error: "Pick a look." };
  const look = input.look as AutopilotLook;
  // Gemini is the default and only AI provider in Sozal.
  const captionProvider: CaptionProvider = "GEMINI";
  void PROVIDERS;
  const colors = input.colors;
  if (![colors.background, colors.accent, colors.text].every((value) => HEX.test(value))) return { ok: false as const, error: "Colours must look like #1A2B3C." };

  const accounts = await prisma.socialAccount.findMany({
    where: { workspaceId: current.workspaceId, health: "HEALTHY", disconnectedAt: null, postformeAccountId: { not: null } },
    select: { id: true, platform: true },
  });
  const usable = accounts.filter((account) => !isReminderPlatform(account.platform));
  if (usable.length === 0) return { ok: false as const, error: "Pick at least one connected account." };

  const settings: AutopilotSettings = {
    ...(alternate ? { mode: "ALTERNATE_30" as const } : {}),
    count,
    startDate: input.startDate,
    times,
    perDay,
    kinds,
    look,
    accountIds: usable.map((account) => account.id),
    notes: input.notes.trim().slice(0, 2000),
    colors,
    timezone,
    captionProvider,
  };
  const batch = await prisma.autopilotBatch.create({
    data: {
      workspaceId: current.workspaceId,
      createdById: user.id,
      settings: settings as unknown as Prisma.InputJsonValue,
      total: count,
      estCents: estimateCents(settings, { fal: await falConfigured() }),
    },
  });
  startJob(batch.id);
  revalidatePath("/dashboard/autopilot");
  return { ok: true as const, batchId: batch.id };
}

/** One screenshot post a day about the tools on a page, written by Gemini. */
export async function createToolPostsBatch(input: { sourceUrl: string; youtubeUrl: string; joinUrl: string; startDate: string; time: string; days: number; autoSchedule: boolean }) {
  const context = await editor();
  if ("error" in context) return { ok: false as const, error: context.error };
  const { user, current } = context;
  const timezone = current.workspace.timezone;
  const sourceUrl = publicHttpsUrl(input.sourceUrl);
  const youtubeUrl = publicHttpsUrl(input.youtubeUrl);
  const joinUrl = publicHttpsUrl(input.joinUrl);
  if (!sourceUrl) return { ok: false as const, error: "The tools page must be a public https link." };
  if (!youtubeUrl) return { ok: false as const, error: "The YouTube link must be a public https link." };
  if (!joinUrl) return { ok: false as const, error: "The join link must be a public https link." };
  // Long links would leave no room for words on X, Bluesky and Pinterest.
  if ([sourceUrl, youtubeUrl, joinUrl].some((url) => url.length > 90)) return { ok: false as const, error: "Use links under 90 characters." };
  const days = Math.round(Number(input.days));
  if (!Number.isFinite(days) || days < 1 || days > 30) return { ok: false as const, error: "Pick between 1 and 30 days." };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time)) return { ok: false as const, error: "Pick a time." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate) || input.startDate < dayKey(new Date(), timezone)) return { ok: false as const, error: "Pick today or a later day." };
  if (!autopilotMock() && !(await geminiConfigured())) return { ok: false as const, error: "Add your Gemini keys in Admin > Integrations first." };
  const running = await prisma.autopilotBatch.count({ where: { workspaceId: current.workspaceId, status: { in: ["QUEUED", "PLANNING", "RENDERING"] } } });
  if (running) return { ok: false as const, error: "A batch is already running for this brand." };

  const settings: AutopilotSettings = {
    mode: "TOOL_OF_DAY",
    count: days,
    startDate: input.startDate,
    times: [input.time],
    perDay: 1,
    kinds: [],
    look: "TEMPLATE",
    accountIds: [],
    notes: "",
    colors: { background: "#101828", accent: "#F97316", text: "#FFFFFF" },
    timezone,
    captionProvider: "GEMINI",
    toolPosts: { sourceUrl, youtubeUrl, joinUrl, autoSchedule: Boolean(input.autoSchedule) },
  };
  const batch = await prisma.autopilotBatch.create({
    data: { workspaceId: current.workspaceId, createdById: user.id, settings: settings as unknown as Prisma.InputJsonValue, total: days, estCents: 0 },
  });
  startJob(batch.id);
  revalidatePath("/dashboard/autopilot");
  return { ok: true as const, batchId: batch.id };
}

async function ownBatch(batchId: string) {
  const context = await editor();
  if ("error" in context) return { error: context.error };
  const batch = await prisma.autopilotBatch.findFirst({ where: { id: batchId, workspaceId: context.current.workspaceId } });
  if (!batch) return { error: "That batch is no longer here." as const };
  return { user: context.user, current: context.current, batch };
}

export async function retryAutopilotBatch(batchId: string) {
  const context = await ownBatch(batchId);
  if ("error" in context) return { ok: false as const, error: context.error };
  if (context.batch.status !== "FAILED" && context.batch.status !== "READY") return { ok: false as const, error: "This batch is still running." };
  await prisma.autopilotBatch.update({ where: { id: batchId }, data: { status: "QUEUED", error: null } });
  startJob(batchId);
  revalidatePath("/dashboard/autopilot");
  return { ok: true as const };
}

/** Schedule every draft in the batch. This is the step that makes the posts go out. */
export async function scheduleAutopilotDrafts(batchId: string) {
  const context = await ownBatch(batchId);
  if ("error" in context) return { ok: false as const, error: context.error };
  const result = await scheduleAutopilotBatch(batchId, context.current.workspaceId, context.user.id);
  revalidatePath("/dashboard/autopilot");
  revalidatePath("/dashboard/calendar");
  return { ok: true as const, ...result };
}

/** Delete the batch's posts that are still drafts. Scheduled or sent posts are left alone. */
export async function discardAutopilotDrafts(batchId: string) {
  const context = await ownBatch(batchId);
  if ("error" in context) return { ok: false as const, error: context.error };
  if (["QUEUED", "PLANNING", "RENDERING"].includes(context.batch.status)) return { ok: false as const, error: "Wait for the batch to finish first." };
  const removed = await prisma.post.deleteMany({ where: { autopilotBatchId: batchId, status: "DRAFT" } });
  revalidatePath("/dashboard/autopilot");
  revalidatePath("/dashboard/calendar");
  return { ok: true as const, removed: removed.count };
}
