import type { ToolPostSettings, ToolSlot } from "@/lib/autopilot/tool-posts";

export type AutopilotKind = "CAROUSEL" | "GIF" | "VIDEO";
export type AutopilotLook = "TEMPLATE" | "AI_IMAGES" | "AI_VIDEO";
export type CaptionProvider = "OLLAMA" | "GEMINI";

export const KIND_LABELS: Record<AutopilotKind, string> = {
  CAROUSEL: "Carousel",
  GIF: "GIF",
  VIDEO: "Short video",
};

export const LOOK_LABELS: Record<AutopilotLook, string> = {
  TEMPLATE: "Free templates",
  AI_IMAGES: "AI pictures",
  AI_VIDEO: "AI pictures + AI video",
};

export const CAPTION_PROVIDER_LABELS: Record<CaptionProvider, string> = {
  OLLAMA: "Local Ollama (free)",
  GEMINI: "Gemini",
};

/** CLASSIC: the original kinds rotation. ALTERNATE_30: high-value 30-day plan, GIF on even days, Reel on odd days.
 * SHORTS: motion-graphics Shorts only, under 25 seconds, cut to the beat.
 * TOOL_OF_DAY: one screenshot post a day about a tool on the brand's site. */
export type AutopilotMode = "CLASSIC" | "ALTERNATE_30" | "TOOL_OF_DAY" | "SHORTS";

export type AutopilotSettings = {
  /** Absent means CLASSIC, so older batches keep working. */
  mode?: AutopilotMode;
  count: number;
  /** First day, YYYY-MM-DD in the brand's timezone. */
  startDate: string;
  /** Posting times, HH:MM, used in turn. */
  times: string[];
  perDay: number;
  kinds: AutopilotKind[];
  look: AutopilotLook;
  accountIds: string[];
  notes: string;
  colors: { background: string; accent: string; text: string };
  timezone: string;
  /** Who writes captions. Defaults to local Ollama. */
  captionProvider: CaptionProvider;
  /** TOOL_OF_DAY only. */
  toolPosts?: ToolPostSettings;
};

export type PlannedSlide = { heading: string; body: string };

export type PlannedPost = {
  index: number;
  kind: AutopilotKind;
  scheduledLocal: string;
  topic: string;
  title: string;
  slides: PlannedSlide[];
  caption: string;
  hashtags: string[];
  imagePrompt: string;
  videoPrompt: string;
  /** High-value mode: the thumbnail headline, the call to action, and the link text shown on the end card. */
  hook?: string;
  cta?: string;
  linkText?: string;
  /** Topic tags (no #); per-network tag counts are applied when the captions are built. */
  topicTags?: string[];
  /** Instagram first-comment text (the link). Kept for the owner to paste: Post for Me has no first-comment field. */
  firstComment?: string;
  /** Why a caption was rewritten by the quality gate. */
  qualityNotes?: string[];
  /** TOOL_OF_DAY: the page this post is about, and text to paste where Sozal cannot post. */
  tool?: ToolSlot;
  pasteText?: { youtubePost: string; community: string };
  /** SHORTS: the written script; the renderer cleans and fits it. */
  short?: { hook: string; scenes: { heading?: string; visual?: string; items?: string[]; effect?: string; screen?: number; to?: number; element?: string }[] };
  /** SHORTS: the app or site this video shows, for loadProduct(). */
  product?: { key: string; name: string; url: string };
  /** Filled after rendering. */
  postIds?: string[];
  status?: "planned" | "done" | "error";
  error?: string;
};

/** Rough provider prices checked on 3 Dec 2026 (Google and fal.ai pricing pages). */
export const PRICES = {
  imageCents: 3.36,
  videoCentsPerSecond: 7,
  videoSeconds: 5,
};

export function estimateCents(settings: Pick<AutopilotSettings, "count" | "kinds" | "look">, options?: { fal?: boolean }) {
  if (settings.look === "TEMPLATE") return 0;
  const perKind = settings.count / Math.max(1, settings.kinds.length);
  let cents = 0;
  for (const kind of settings.kinds) {
    if (kind === "CAROUSEL") cents += perKind * 5 * PRICES.imageCents;
    if (kind === "GIF") cents += perKind * 1 * PRICES.imageCents;
    if (kind === "VIDEO") {
      // Without fal.ai, AI video is made from Gemini scene pictures (about 4 per video) rendered locally.
      const geminiVideo = settings.look === "AI_VIDEO" && options?.fal === false;
      cents += settings.look === "AI_VIDEO" ? (geminiVideo ? perKind * 4 * PRICES.imageCents : perKind * PRICES.videoSeconds * PRICES.videoCentsPerSecond) : perKind * 4 * PRICES.imageCents;
    }
  }
  return Math.round(cents);
}
