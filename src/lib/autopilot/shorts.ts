import "server-only";

import type { Prisma } from "@prisma/client";

import { autopilotMock, geminiConfigured, writeJsonBest } from "@/lib/autopilot/ai";
import { inferBrandType, selectLinks, type BrandProfile } from "@/lib/autopilot/brand-plan";
import { slots } from "@/lib/autopilot/planner";
import { loadProduct, productKeys, type ShortProduct } from "@/lib/autopilot/shorts-products";
import { brandFacts, buildShortsPrompt, patiently, shortProblems, type WrittenShort } from "@/lib/autopilot/shorts-prompt";
import type { AutopilotSettings, PlannedPost } from "@/lib/autopilot/types";
import { hashSeed } from "@/lib/creative/spec";
import { hyperframesBin } from "@/lib/creative/render";
import { prisma } from "@/lib/db";
import { enqueueAutopilot } from "@/lib/jobs/queue";
import { ensureHashtags } from "@/lib/social-copy/generate";
import { dayKey } from "@/lib/time";

const CHUNK = 5;
const ROUNDS = 3;
/** About two hours of waiting in all before a run gives up on an overloaded Gemini. */
const PAUSES_SEC = [20, 40, 60, 120, 300, 300, 600, 600, 900, 900, 1800, 1800];
/** Used when nobody picked brand colours, so each brand still keeps one look. */
const ACCENTS = ["#F97316", "#38BDF8", "#22C55E", "#FACC15", "#FB7185", "#A78BFA"];

/** Write every script. A script that still fails its checks is marked as an error, never padded with filler. */
export async function writeShortsPlan(input: { brand: BrandProfile; settings: AutopilotSettings; recent: string[]; onChunk?: (done: number) => Promise<void>; onNote?: (line: string) => Promise<void> }) {
  const all = slots(input.settings);
  const plan: PlannedPost[] = [];
  const usedHooks: string[] = [];
  const facts = brandFacts(input.brand);
  // Text and screen maps only: the pictures themselves are loaded again when each video is made.
  const products: Pick<ShortProduct, "key" | "name" | "facts" | "url" | "screens">[] = [];
  const screenCount = new Map<string, number>();
  for (const key of await productKeys(input.brand)) {
    try {
      const { app, ...product } = await loadProduct(key, input.brand.name);
      if (!app.shots.length) throw new Error("none of its pictures shows a clear screen");
      products.push(product);
      screenCount.set(key, app.shots.length);
    } catch (error) {
      await input.onNote?.(`Left out ${key}: ${error instanceof Error ? error.message : "it could not be loaded"}`);
    }
  }
  if (!products.length) await input.onNote?.("No app or website screens were found, so these Shorts show graphics only. Add an App Store link to the brand to show the app.");
  const productFor = (index: number) => (products.length ? products[index % products.length] : null);
  const link = selectLinks(input.brand, inferBrandType(input.brand)).urls[0]?.url;

  for (let start = 0; start < all.length; start += CHUNK) {
    let pending = all.slice(start, start + CHUNK);
    let retry: string[] = [];
    const why = new Map<number, string>();
    const made = new Map<number, WrittenShort>();
    for (let round = 0; round < ROUNDS && pending.length; round += 1) {
      const prompt = buildShortsPrompt({ brand: input.brand, products: pending.map((slot) => productFor(slot.index)), dates: pending.map((slot) => slot.scheduledLocal.slice(0, 10)), recent: input.recent, usedHooks, retry });
      const answer = await patiently(
        () => writeJsonBest<{ posts?: WrittenShort[] } | WrittenShort[]>(prompt),
        PAUSES_SEC,
        async (seconds) => input.onNote?.(`Gemini is busy. Trying again in ${seconds} seconds.`),
      );
      // The lighter model sometimes drops the wrapper around the list, or around a single script.
      const posts = Array.isArray(answer) ? answer : (answer.posts ?? ((answer as WrittenShort).hook ? [answer as WrittenShort] : []));
      if (!posts.length) console.warn("[sozal] no Shorts scripts in the answer:", JSON.stringify(answer).slice(0, 200));
      retry = [];
      pending = pending.filter((slot, n) => {
        const post = posts[n];
        const product = productFor(slot.index);
        const problems = post ? shortProblems(post, { facts: `${facts}\n${product?.facts ?? ""}`, usedHooks, screens: product ? screenCount.get(product.key) : 0 }) : ["No script came back."];
        if (post && !problems.length) {
          made.set(slot.index, post);
          usedHooks.push(String(post.hook).trim());
          return false;
        }
        why.set(slot.index, problems.join(" "));
        retry.push(...problems);
        return true;
      });
    }
    for (const slot of all.slice(start, start + CHUNK)) {
      const post = made.get(slot.index);
      const product = productFor(slot.index);
      const hook = String(post?.hook ?? "").trim();
      const caption = String(post?.caption ?? "").trim();
      const tags = ensureHashtags(post?.hashtags ?? [], { brand: input.brand, topic: String(post?.topic ?? ""), title: String(post?.title ?? hook), caption });
      plan.push({
        index: slot.index,
        kind: "VIDEO",
        scheduledLocal: slot.scheduledLocal,
        topic: String(post?.topic ?? hook).slice(0, 120),
        title: String(post?.title ?? hook).slice(0, 100),
        slides: [],
        short: post ? { hook, scenes: post.scenes ?? [] } : undefined,
        product: product ? { key: product.key, name: product.name, url: product.url } : undefined,
        caption,
        hashtags: tags,
        topicTags: tags,
        hook,
        cta: String(post?.cta ?? "").trim(),
        linkText: product?.key.startsWith("app:") ? "On the App Store" : link,
        imagePrompt: "",
        videoPrompt: "",
        status: "planned",
        error: post ? undefined : why.get(slot.index),
      });
    }
    await input.onChunk?.(plan.length);
  }
  return plan;
}

/** Start a run of Shorts for one brand. Everything is saved as drafts for review. */
export async function startShortsBatch(input: { workspaceId: string; userId: string; count: number; startDate?: string; time?: string; notes?: string; colors?: AutopilotSettings["colors"] }) {
  const workspace = await prisma.workspace.findUnique({ where: { id: input.workspaceId }, select: { id: true, name: true, timezone: true } });
  if (!workspace) return { ok: false as const, error: "Brand not found." };
  const count = Math.round(Number(input.count));
  if (!Number.isFinite(count) || count < 1 || count > 60) return { ok: false as const, error: "Pick between 1 and 60 Shorts." };
  const time = input.time || "19:00";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { ok: false as const, error: "Use a time like 19:00." };
  const today = dayKey(new Date(), workspace.timezone);
  const startDate = input.startDate || dayKey(new Date(Date.now() + 86_400_000), workspace.timezone);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || startDate < today) return { ok: false as const, error: "Pick today or a later start date." };
  if (!autopilotMock() && !(await geminiConfigured())) return { ok: false as const, error: "Add a Gemini API key in Admin > Integrations first." };
  if (!hyperframesBin()) return { ok: false as const, error: "The motion-graphics engine (HyperFrames) is not installed on this server." };
  const running = await prisma.autopilotBatch.count({ where: { workspaceId: workspace.id, status: { in: ["QUEUED", "PLANNING", "RENDERING"] } } });
  if (running) return { ok: false as const, error: `A batch is already running for ${workspace.name}.` };
  // No instructions this time: keep the ones from the brand's last run, which usually hold the App Store link.
  let notes = (input.notes ?? "").trim().slice(0, 2000);
  if (!notes) {
    const last = await prisma.autopilotBatch.findFirst({ where: { workspaceId: workspace.id, settings: { path: ["mode"], equals: "SHORTS" } }, orderBy: { createdAt: "desc" }, select: { settings: true } });
    notes = (last?.settings as unknown as AutopilotSettings | undefined)?.notes ?? "";
  }
  const settings: AutopilotSettings = {
    mode: "SHORTS",
    count,
    startDate,
    times: [time],
    perDay: 1,
    kinds: ["VIDEO"],
    look: "TEMPLATE",
    accountIds: [],
    notes,
    colors: input.colors ?? { background: "#101828", accent: ACCENTS[hashSeed(workspace.name) % ACCENTS.length], text: "#FFFFFF" },
    timezone: workspace.timezone,
    captionProvider: "GEMINI",
  };
  const batch = await prisma.autopilotBatch.create({ data: { workspaceId: workspace.id, createdById: input.userId, settings: settings as unknown as Prisma.InputJsonValue, total: count, estCents: 0 } });
  try {
    await enqueueAutopilot(batch.id);
  } catch (error) {
    console.error("[sozal] shorts batch could not be queued", error);
    await prisma.autopilotBatch.update({ where: { id: batch.id }, data: { status: "FAILED", error: "The job queue is not reachable. Press Retry in Autopilot." } });
    return { ok: false as const, error: "The job queue is not reachable. Try again in a few minutes." };
  }
  return { ok: true as const, batchId: batch.id, brand: workspace.name, count, startDate, time };
}
