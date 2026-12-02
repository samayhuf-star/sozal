export const PLATFORMS = [
  { id: "INSTAGRAM", api: "instagram", label: "Instagram", captionLimit: 2200, tone: "bg-pink-500/15 text-pink-700 dark:text-pink-300" },
  { id: "FACEBOOK", api: "facebook", label: "Facebook", captionLimit: 5000, tone: "bg-blue-500/15 text-blue-700 dark:text-blue-300" },
  { id: "X", api: "x", label: "X", captionLimit: 280, tone: "bg-neutral-500/15 text-neutral-800 dark:text-neutral-200" },
  { id: "LINKEDIN", api: "linkedin", label: "LinkedIn", captionLimit: 3000, tone: "bg-sky-500/15 text-sky-800 dark:text-sky-200" },
  { id: "TIKTOK", api: "tiktok", label: "TikTok", captionLimit: 2200, tone: "bg-neutral-500/15 text-neutral-800 dark:text-neutral-200" },
  { id: "YOUTUBE", api: "youtube", label: "YouTube", captionLimit: 5000, tone: "bg-red-500/15 text-red-700 dark:text-red-300" },
  { id: "THREADS", api: "threads", label: "Threads", captionLimit: 500, tone: "bg-neutral-500/15 text-neutral-800 dark:text-neutral-200" },
  { id: "PINTEREST", api: "pinterest", label: "Pinterest", captionLimit: 500, tone: "bg-rose-500/15 text-rose-700 dark:text-rose-300" },
  { id: "BLUESKY", api: "bluesky", label: "Bluesky", captionLimit: 300, tone: "bg-sky-500/15 text-sky-800 dark:text-sky-200" },
  { id: "TIKTOK_BUSINESS", api: "tiktok_business", label: "TikTok Business", captionLimit: 2200, tone: "bg-neutral-500/15 text-neutral-800 dark:text-neutral-200" },
  { id: "QUORA", api: "quora", label: "Quora", captionLimit: 10000, tone: "bg-red-500/15 text-red-800 dark:text-red-200" },
] as const;

export type PlatformId = (typeof PLATFORMS)[number]["id"];

const byId = new Map(PLATFORMS.map((platform) => [platform.id, platform]));

/**
 * Networks with no posting API. Sozal does not publish to them: at the scheduled time it
 * emails the post to the person who wrote it, they post it themselves, then mark it posted.
 */
export const REMINDER_PLATFORMS: ReadonlySet<string> = new Set(["QUORA"]);

export function isReminderPlatform(id: string) {
  return REMINDER_PLATFORMS.has(id);
}

/** Quora question links only: https, on quora.com or a subdomain of it. */
export function normalizeQuoraLink(value: string | null | undefined) {
  const raw = value?.trim();
  if (!raw) return { ok: true as const, url: null };
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false as const, error: "The Quora link is not a web address." };
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || !(host === "quora.com" || host.endsWith(".quora.com"))) {
    return { ok: false as const, error: "The Quora link must start with https:// and be on quora.com." };
  }
  url.hash = "";
  return { ok: true as const, url: url.toString() };
}

export function platformById(id: string) {
  return byId.get(id as PlatformId);
}

export function platformFromApi(value: string) {
  const normalized = value.trim().toLowerCase() === "twitter" ? "x" : value.trim().toLowerCase();
  return PLATFORMS.find((platform) => platform.api === normalized);
}

export function platformInitial(id: string) {
  return platformById(id)?.label.slice(0, 2).toUpperCase() ?? id.slice(0, 2);
}

/** Platforms shown on each Brands row (TikTok Business shares the TikTok mark). */
export const BRAND_ROW_PLATFORMS = PLATFORMS.filter((platform) => platform.id !== "TIKTOK_BUSINESS");
