/** Pure data for the shared platform badge (unit tested). No React in here. */

export const BADGE_SHORT_LABEL: Record<string, string> = {
  X: "X",
  LINKEDIN: "LinkedIn",
  INSTAGRAM: "IG",
  FACEBOOK: "FB",
  YOUTUBE: "YouTube",
  THREADS: "Threads",
  PINTEREST: "Pinterest",
  TIKTOK: "TikTok",
  TIKTOK_BUSINESS: "TikTok",
  BLUESKY: "Bluesky",
  QUORA: "Quora",
};

export const BADGE_FULL_LABEL: Record<string, string> = {
  X: "X",
  LINKEDIN: "LinkedIn",
  INSTAGRAM: "Instagram",
  FACEBOOK: "Facebook",
  YOUTUBE: "YouTube",
  THREADS: "Threads",
  PINTEREST: "Pinterest",
  TIKTOK: "TikTok",
  TIKTOK_BUSINESS: "TikTok Business",
  BLUESKY: "Bluesky",
  QUORA: "Quora",
};

/** Per-target status: words for screen readers and the colour classes for sighted users. */
export const TARGET_STATUS: Record<string, { text: string; className: string }> = {
  PENDING: { text: "draft", className: "border-dashed border-muted-foreground/60 bg-background text-muted-foreground" },
  SCHEDULED: { text: "scheduled", className: "border-border bg-secondary text-foreground" },
  PUBLISHING: { text: "publishing", className: "border-amber-300 bg-amber-100 text-amber-900 dark:border-amber-700 dark:bg-amber-900/40 dark:text-amber-100" },
  PUBLISHED: { text: "published", className: "border-emerald-300 bg-emerald-100 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-100" },
  FAILED: { text: "failed", className: "border-rose-300 bg-[var(--rose-tile)] text-foreground dark:border-rose-700" },
  REMINDED: { text: "reminder sent", className: "border-violet-300 bg-violet-100 text-violet-900 dark:border-violet-700 dark:bg-violet-900/40 dark:text-violet-100" },
};

export function badgeShortLabel(platform: string) {
  return BADGE_SHORT_LABEL[platform] ?? platform.charAt(0) + platform.slice(1).toLowerCase();
}

export function badgeFullLabel(platform: string) {
  return BADGE_FULL_LABEL[platform] ?? badgeShortLabel(platform);
}

export function targetStatusInfo(status: string | null | undefined) {
  return TARGET_STATUS[status ?? ""] ?? { text: "no status", className: "border-border bg-secondary text-muted-foreground" };
}

/** The accessible name read out for a badge, e.g. "Instagram: scheduled". */
export function badgeAriaLabel(platform: string, status?: string | null) {
  return status === undefined ? badgeFullLabel(platform) : `${badgeFullLabel(platform)}: ${targetStatusInfo(status).text}`;
}

export type BadgeTarget = { platform: string; status?: string | null; account?: string | null };

/** One badge per platform, keeping the "worst" status when several accounts share a network. */
const STATUS_RANK: Record<string, number> = { FAILED: 5, PUBLISHING: 4, REMINDED: 3, SCHEDULED: 2, PENDING: 1, PUBLISHED: 0 };

export function groupBadgeTargets(targets: BadgeTarget[]): (BadgeTarget & { count: number })[] {
  const byPlatform = new Map<string, BadgeTarget & { count: number }>();
  for (const target of targets) {
    const existing = byPlatform.get(target.platform);
    if (!existing) {
      byPlatform.set(target.platform, { ...target, count: 1 });
      continue;
    }
    existing.count += 1;
    if ((STATUS_RANK[target.status ?? ""] ?? -1) > (STATUS_RANK[existing.status ?? ""] ?? -1)) existing.status = target.status;
  }
  return [...byPlatform.values()];
}
