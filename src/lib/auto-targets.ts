import "server-only";

import type { MediaKind, SocialPlatform } from "@prisma/client";

import { prisma } from "@/lib/db";
import { isReminderPlatform } from "@/lib/platforms";

const IMAGE_PLATFORMS = new Set<SocialPlatform>(["INSTAGRAM", "FACEBOOK", "X", "LINKEDIN", "THREADS", "PINTEREST"]);
const VIDEO_PLATFORMS = new Set<SocialPlatform>([...IMAGE_PLATFORMS, "YOUTUBE"]);

/** Automatic video posts support every network in the brief; image posts exclude YouTube. */
export function acceptsMedia(platform: SocialPlatform, kind: MediaKind) {
  if (isReminderPlatform(platform)) return false;
  return kind === "VIDEO" ? VIDEO_PLATFORMS.has(platform) : IMAGE_PLATFORMS.has(platform);
}

/** Automatic jobs get every connected healthy account, not a stale caller-supplied subset. */
export async function automaticTargetAccounts(workspaceId: string, mediaKinds: MediaKind[]) {
  const accounts = await prisma.socialAccount.findMany({
    where: {
      workspaceId,
      health: "HEALTHY",
      disconnectedAt: null,
      postformeAccountId: { not: null },
    },
    select: { id: true, platform: true, username: true },
    orderBy: [{ platform: "asc" }, { username: "asc" }],
  });
  return accounts.filter((account) => mediaKinds.length === 0 || mediaKinds.every((kind) => acceptsMedia(account.platform, kind)));
}
