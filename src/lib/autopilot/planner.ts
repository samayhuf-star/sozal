import "server-only";

import { autopilotMock, writeJson } from "@/lib/autopilot/ai";
import type { AutopilotKind, AutopilotSettings, PlannedPost } from "@/lib/autopilot/types";
import { alternatingKind } from "@/lib/autopilot/alternation";
import { shiftDayKey } from "@/lib/time";
import { ensureHashtags } from "@/lib/social-copy/generate";

const SLIDES: Record<AutopilotKind, [number, number]> = {
  CAROUSEL: [5, 7],
  GIF: [3, 4],
  VIDEO: [4, 5],
};

/** Lay the posts out on the calendar: perDay posts a day at the given times, kinds in turn. */
export function slots(settings: AutopilotSettings) {
  const times = settings.times.length ? settings.times : ["10:00"];
  return Array.from({ length: settings.count }, (_, index) => {
    const day = Math.floor(index / settings.perDay);
    const time = times[index % settings.perDay] ?? times[times.length - 1];
    return {
      index,
      // ALTERNATE_30: the kind follows the day index from the start date (day 1 GIF, day 2 Reel, ...).
      kind: settings.mode === "ALTERNATE_30" ? alternatingKind(day) : settings.kinds[index % settings.kinds.length],
      scheduledLocal: `${shiftDayKey(settings.startDate, day, settings.timezone)}T${time}`,
    };
  });
}

type Written = {
  posts: {
    topic?: string;
    title?: string;
    slides?: { heading?: string; body?: string }[];
    caption?: string;
    hashtags?: string[];
    imagePrompt?: string;
    videoPrompt?: string;
  }[];
};


function asStringList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string") {
    return value
      .split(/[,\n]+|\s+#/)
      .map((item) => item.replace(/^#/, "").trim())
      .filter(Boolean);
  }
  return [];
}

function prompt(input: { brand: string; notes: string; recent: string[]; taste?: string; batch: ReturnType<typeof slots> }) {
  const items = input.batch
    .map((slot, n) => `${n + 1}. ${slot.kind} for ${slot.scheduledLocal.replace("T", " ")} (${SLIDES[slot.kind][0]}-${SLIDES[slot.kind][1]} slides)`)
    .join("\n");
  return `You are the social media lead for the brand "${input.brand}".
About the brand and what to post about (from its owner):
${input.notes || "(no notes: infer the brand's business from its name and keep posts useful and on-brand)"}

Recent captions already used (do not repeat these ideas):
${input.recent.slice(0, 15).map((caption) => `- ${caption.slice(0, 120)}`).join("\n") || "- none"}
${input.taste ? `\n${input.taste}\n` : ""}
Write ${input.batch.length} distinct posts, in this order:
${items}

Kinds:
- CAROUSEL: swipeable slides. Slide 1 is a scroll-stopping hook, middle slides teach or show one point each, last slide is a call to action.
- GIF: a short looping animation of 3-4 punchy frames, each a few words.
- VIDEO: a 9:16 short video of 4-5 scenes, about 3 seconds each; each scene is one on-screen line.

Rules: English. Each slide heading at most 8 words; slide body at most 22 words (GIF and VIDEO bodies at most 10 words, may be empty).
Caption: 2-4 short sentences in the brand's voice, ending with a soft call to action, no hashtags in the caption.
hashtags: 8 distinct brand/topic hashtags without spaces or #: 1-2 brand tags, the rest specific to that post's topic, mixing broad and niche, most relevant first. Never generic tags like fyp or viral.
title: a clear title under 80 characters (used for YouTube).
imagePrompt: a vivid prompt for one photographic background picture for the post, no text or logos in the image.
videoPrompt: for VIDEO only, a cinematic 5-second vertical clip prompt with no text; otherwise "".
Never invent statistics, prices, discounts, awards or customer quotes. Make no medical, legal or financial promises.

Return JSON: {"posts":[{"topic":"","title":"","slides":[{"heading":"","body":""}],"caption":"","hashtags":[""],"imagePrompt":"","videoPrompt":""}]}`;
}

function mockPost(brand: string, slot: ReturnType<typeof slots>[number]): Written["posts"][number] {
  const n = slot.index + 1;
  const count = SLIDES[slot.kind][0];
  return {
    topic: `Sample idea ${n}`,
    title: `${brand}: sample ${slot.kind.toLowerCase()} ${n}`,
    slides: Array.from({ length: count }, (_, i) => ({
      heading: i === 0 ? `Idea ${n}: the hook goes here` : i === count - 1 ? `Follow ${brand} for more` : `Point ${i} in a few words`,
      body: i === 0 ? "A sample line written in test mode." : "Supporting line for this slide.",
    })),
    caption: `This is sample post ${n} for ${brand}, written in test mode with no AI. Save it for later.`,
    hashtags: ["sozal", "socialmedia", "marketing", "smallbusiness", "contentcreator", "tips"],
    imagePrompt: "abstract soft gradient background",
    videoPrompt: slot.kind === "VIDEO" ? "slow cinematic pan over a city at dusk" : "",
  };
}

export async function writePlan(input: { brand: string; settings: AutopilotSettings; recent: string[]; taste?: string; onChunk?: (done: number) => Promise<void> }) {
  const all = slots(input.settings);
  const plan: PlannedPost[] = [];
  const provider = input.settings.captionProvider ?? "OLLAMA";
  // Ollama on the shared VM: small sequential chunks so we do not overload it.
  const chunk = provider === "OLLAMA" ? 1 : 10;
  for (let start = 0; start < all.length; start += chunk) {
    const batch = all.slice(start, start + chunk);
    let written: Written["posts"];
    if (autopilotMock()) {
      written = batch.map((slot) => mockPost(input.brand, slot));
    } else {
      const result = await writeJson<Written>(
        prompt({ brand: input.brand, notes: input.settings.notes, recent: [...input.recent, ...plan.map((item) => item.caption)], taste: input.taste, batch }),
        provider,
      );
      written = Array.isArray(result.posts) ? result.posts : [];
    }
    batch.forEach((slot, n) => {
      const post = written[n] ?? mockPost(input.brand, slot);
      const [min, max] = SLIDES[slot.kind];
      const slides = (post.slides ?? [])
        .map((slide) => ({ heading: String(slide.heading ?? "").trim(), body: String(slide.body ?? "").trim() }))
        .filter((slide) => slide.heading || slide.body)
        .slice(0, max);
      while (slides.length < min) slides.push({ heading: input.brand, body: "" });
      plan.push({
        index: slot.index,
        kind: slot.kind,
        scheduledLocal: slot.scheduledLocal,
        topic: String(post.topic ?? "").slice(0, 120),
        title: String(post.title ?? post.topic ?? input.brand).slice(0, 120),
        slides,
        caption: String(post.caption ?? "").trim(),
        hashtags: ensureHashtags(asStringList(post.hashtags), {
          brand: { name: input.brand, notes: input.settings.notes },
          topic: String(post.topic ?? ""),
          title: String(post.title ?? ""),
          caption: String(post.caption ?? ""),
        }),
        imagePrompt: String(post.imagePrompt ?? "").slice(0, 600),
        videoPrompt: String(post.videoPrompt ?? "").slice(0, 600),
        status: "planned",
      });
    });
    await input.onChunk?.(plan.length);
  }
  return plan;
}
