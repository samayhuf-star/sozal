import type { AccountHealth, MediaKind, SocialPlatform } from "@prisma/client";

import { isReminderPlatform } from "@/lib/platforms";

/**
 * Pure rules for which accounts automatic posts go to (unit tested; no database).
 *
 * EXPIRING accounts still publish: their token works until it actually expires, and
 * Instagram/Facebook tokens sit in EXPIRING for weeks. Leaving them out silently dropped
 * those networks from every automatic post. RECONNECT, ERROR and DISCONNECTED are skipped.
 */
export const AUTO_TARGET_HEALTH: AccountHealth[] = ["HEALTHY", "EXPIRING"];

const IMAGE_PLATFORMS = new Set<SocialPlatform>(["INSTAGRAM", "FACEBOOK", "X", "LINKEDIN", "THREADS", "PINTEREST"]);
const VIDEO_PLATFORMS = new Set<SocialPlatform>([...IMAGE_PLATFORMS, "YOUTUBE"]);

/** Automatic video posts support every network in the brief; image posts exclude YouTube. */
export function acceptsMedia(platform: SocialPlatform, kind: MediaKind) {
  if (isReminderPlatform(platform)) return false;
  return kind === "VIDEO" ? VIDEO_PLATFORMS.has(platform) : IMAGE_PLATFORMS.has(platform);
}

export type AutoTargetCandidate = {
  id: string;
  platform: SocialPlatform;
  username: string;
  health: AccountHealth;
  disconnectedAt: Date | null;
  postformeAccountId: string | null;
};

export function selectAutoTargets<T extends AutoTargetCandidate>(accounts: T[], mediaKinds: MediaKind[]): T[] {
  return accounts
    .filter((account) => AUTO_TARGET_HEALTH.includes(account.health) && !account.disconnectedAt && Boolean(account.postformeAccountId))
    .filter((account) => mediaKinds.length === 0 || mediaKinds.every((kind) => acceptsMedia(account.platform, kind)))
    .sort((a, b) => a.platform.localeCompare(b.platform) || a.username.localeCompare(b.username));
}
