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

export type AutopilotSettings = {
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

export function estimateCents(settings: Pick<AutopilotSettings, "count" | "kinds" | "look">) {
  if (settings.look === "TEMPLATE") return 0;
  const perKind = settings.count / Math.max(1, settings.kinds.length);
  let cents = 0;
  for (const kind of settings.kinds) {
    if (kind === "CAROUSEL") cents += perKind * 5 * PRICES.imageCents;
    if (kind === "GIF") cents += perKind * 1 * PRICES.imageCents;
    if (kind === "VIDEO") {
      cents += settings.look === "AI_VIDEO" ? perKind * PRICES.videoSeconds * PRICES.videoCentsPerSecond : perKind * 4 * PRICES.imageCents;
    }
  }
  return Math.round(cents);
}
