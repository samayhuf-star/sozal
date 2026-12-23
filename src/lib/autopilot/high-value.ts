import "server-only";

import { autopilotMock, writeJson } from "@/lib/autopilot/ai";
import {
  buildHighValuePrompt,
  checkCaptionQuality,
  inferBrandType,
  qualityFeedback,
  selectLinks,
  templateCaption,
  type BrandProfile,
  type BrandType,
  type LinkChoice,
} from "@/lib/autopilot/brand-plan";
import { slots } from "@/lib/autopilot/planner";
import type { AutopilotSettings, PlannedPost } from "@/lib/autopilot/types";
import { ensureHashtags } from "@/lib/social-copy/generate";

type Written = {
  posts: { topic?: string; title?: string; hook?: string; slides?: { heading?: string; body?: string }[]; caption?: string; hashtags?: string[]; cta?: string }[];
};

const MAX_ROUNDS = 3;

const DEFAULT_CTA: Record<BrandType, string> = {
  YOUTUBE_CHANNEL: "Watch now",
  VIDEO_SERIES: "Watch the full video",
  COURSE: "Join the course",
  SAAS: "Try it today",
  MOBILE_APP: "Download the app",
  GYM: "Book your visit",
  HOSTEL: "Book your stay",
  VILLA: "Book your stay",
  SERVICE: "Get in touch",
  OTHER: "Learn more",
};

function tags(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string") return value.split(/[,\s]+/);
  return [];
}

function propsOf(brand: BrandProfile) {
  return (brand.valueProps ?? "").split(/\n+/).map((line) => line.replace(/^[-*•\s]+/, "").trim()).filter(Boolean);
}

/** Scenes built from the brand's own facts, used when the writer gave too few. */
function factScenes(brand: BrandProfile, count: number, index: number) {
  const props = propsOf(brand);
  const pool = props.length ? props : [brand.tagline ?? `${brand.name} makes this easier`];
  return Array.from({ length: count }, (_, i) => ({ heading: pool[(index + i) % pool.length].slice(0, 48), body: "" }));
}

function linkText(links: LinkChoice) {
  return links.urls[0]?.url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

/**
 * Write the 30-day high-value plan. Every caption goes through the quality gate; failures are sent back to the
 * writer with the reasons (up to MAX_ROUNDS), and anything still failing is replaced by a caption built from the
 * brand's own facts, so no filler is saved.
 */
export async function writeHighValuePlan(input: { brand: BrandProfile; settings: AutopilotSettings; recent: string[]; taste?: string; onChunk?: (done: number) => Promise<void> }) {
  const type = inferBrandType(input.brand);
  const links = selectLinks(input.brand, type);
  const all = slots(input.settings);
  const provider = input.settings.captionProvider ?? "OLLAMA";
  const chunk = provider === "OLLAMA" ? 1 : 6;
  const plan: PlannedPost[] = [];

  for (let start = 0; start < all.length; start += chunk) {
    const batch = all.slice(start, start + chunk);
    const accepted = new Map<number, { written: Written["posts"][number]; notes: string[] }>();
    let pending = batch;
    let retry: { index: number; caption: string; problems: string[] }[] = [];
    const notes = new Map<number, string[]>();

    for (let round = 0; round < MAX_ROUNDS && pending.length > 0 && !autopilotMock(); round += 1) {
      const result = await writeJson<Written>(
        buildHighValuePrompt({
          brand: input.brand,
          type,
          links,
          slots: pending.map((slot) => ({ index: slot.index, kind: slot.kind, date: slot.scheduledLocal.slice(0, 10) })),
          recent: [...input.recent, ...plan.map((item) => item.caption)],
          taste: input.taste,
          retry,
        }),
        provider,
      ).catch(() => ({ posts: [] }) as Written);
      const written = Array.isArray(result.posts) ? result.posts : [];
      const failed: typeof pending = [];
      retry = [];
      pending.forEach((slot, n) => {
        const post = written[n];
        const caption = String(post?.caption ?? "").trim();
        const quality = checkCaptionQuality(caption, { brand: input.brand });
        if (post && quality.ok) accepted.set(slot.index, { written: post, notes: notes.get(slot.index) ?? [] });
        else {
          failed.push(slot);
          notes.set(slot.index, [...(notes.get(slot.index) ?? []), qualityFeedback(quality) || "No caption returned."]);
          retry.push({ index: slot.index, caption, problems: quality.problems.length ? quality.problems : ["No caption returned."] });
        }
      });
      pending = failed;
    }

    for (const slot of batch) {
      const hit = accepted.get(slot.index);
      const post = hit?.written ?? {};
      const fellBack = !hit;
      const caption = fellBack ? templateCaption(input.brand, type, links, slot.index) : String(post.caption).trim();
      const [minScenes, maxScenes] = slot.kind === "GIF" ? [2, 3] : [3, 4];
      const written = (post.slides ?? [])
        .map((s) => ({ heading: String(s.heading ?? "").trim(), body: String(s.body ?? "").trim() }))
        .filter((s) => s.heading || s.body);
      const hook = String(post.hook ?? written[0]?.heading ?? "").trim() || caption.split(/(?<=[.!?])\s/)[0].slice(0, 60);
      const scenes = written.slice(post.hook ? 0 : 1, (post.hook ? 0 : 1) + maxScenes);
      for (const extra of factScenes(input.brand, Math.max(0, minScenes - scenes.length), slot.index)) scenes.push(extra);
      const planTags = ensureHashtags(tags(post.hashtags), { brand: input.brand, topic: String(post.topic ?? ""), title: String(post.title ?? hook), caption });
      plan.push({
        index: slot.index,
        kind: slot.kind,
        scheduledLocal: slot.scheduledLocal,
        topic: String(post.topic ?? hook).slice(0, 120),
        title: String(post.title ?? hook).slice(0, 100),
        slides: [{ heading: hook, body: input.brand.tagline ?? "" }, ...scenes],
        caption,
        hashtags: planTags,
        topicTags: planTags,
        hook,
        cta: String(post.cta ?? "").trim() || DEFAULT_CTA[type],
        linkText: linkText(links),
        imagePrompt: "",
        videoPrompt: "",
        qualityNotes: fellBack ? [`Rewritten from brand facts after the writer failed the quality check: ${(notes.get(slot.index) ?? []).join(" / ").slice(0, 300)}`] : undefined,
        status: "planned",
      });
    }
    await input.onChunk?.(plan.length);
  }
  return plan;
}

/** One fresh caption for an existing post, through the same quality gate (and the same fallback). */
export async function regenerateCaptionText(input: { brand: BrandProfile; kind: "GIF" | "VIDEO"; avoid: string[]; provider?: AutopilotSettings["captionProvider"]; seed: number }) {
  const type = inferBrandType(input.brand);
  const links = selectLinks(input.brand, type);
  let retry: { index: number; caption: string; problems: string[] }[] = [];
  if (!autopilotMock()) {
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      const result = await writeJson<Written>(
        buildHighValuePrompt({ brand: input.brand, type, links, slots: [{ index: 0, kind: input.kind, date: "next" }], recent: input.avoid, retry }),
        input.provider ?? "OLLAMA",
      ).catch(() => ({ posts: [] }) as Written);
      const caption = String(result.posts?.[0]?.caption ?? "").trim();
      const quality = checkCaptionQuality(caption, { brand: input.brand });
      if (quality.ok && !input.avoid.includes(caption)) return { caption, topicTags: ensureHashtags(tags(result.posts?.[0]?.hashtags), { brand: input.brand, caption }), fromTemplate: false };
      retry = [{ index: 0, caption, problems: quality.problems.length ? quality.problems : ["Too similar to an earlier caption."] }];
    }
  }
  const fallback = templateCaption(input.brand, type, links, input.seed);
  return { caption: fallback, topicTags: ensureHashtags([], { brand: input.brand, caption: fallback }), fromTemplate: true };
}
