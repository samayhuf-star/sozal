import "server-only";

import { env } from "@/lib/env";
import { loadSettings } from "@/lib/settings";
import { FOLLOWER_LOOKUP_TIMEOUT_MS } from "@/lib/timeout";

export type FollowerReading = { followers: number | null; source: string | null; note: string | null };

const NONE: FollowerReading = { followers: null, source: null, note: null };

/** YouTube: subscriber count from the YouTube Data API (needs YOUTUBE_API_KEY in admin keys). */
async function youtubeFollowers(input: { channelId?: string | null; username: string }): Promise<FollowerReading> {
  await loadSettings();
  const key = env("YOUTUBE_API_KEY");
  if (!key) return { ...NONE, note: "Add a YouTube Data API key in Admin > Integrations to show subscribers." };
  const query = new URLSearchParams({ part: "statistics", key });
  const id = input.channelId && /^UC[\w-]{20,24}$/.test(input.channelId) ? input.channelId : /^UC[\w-]{20,24}$/.test(input.username) ? input.username : null;
  if (id) query.set("id", id);
  else if (/^[\w.-]{3,30}$/.test(input.username)) query.set("forHandle", `@${input.username.replace(/^@/, "")}`);
  else return { ...NONE, note: "Couldn't match this YouTube channel to look up subscribers." };
  const response = await fetch(`https://www.googleapis.com/youtube/v3/channels?${query.toString()}`, { cache: "no-store", signal: AbortSignal.timeout(FOLLOWER_LOOKUP_TIMEOUT_MS) });
  if (!response.ok) return { ...NONE, note: `YouTube did not return subscribers (${response.status}).` };
  const body = (await response.json()) as { items?: { statistics?: { subscriberCount?: string; hiddenSubscriberCount?: boolean } }[] };
  const stats = body.items?.[0]?.statistics;
  if (!stats) return { ...NONE, note: "Couldn't match this YouTube channel to look up subscribers." };
  if (stats.hiddenSubscriberCount) return { ...NONE, note: "This channel hides its subscriber count." };
  const followers = Number(stats.subscriberCount);
  return Number.isFinite(followers) ? { followers, source: "youtube-data-api", note: null } : NONE;
}

/** True when a YouTube Data API key is saved (Admin > Integrations) or set in the environment. */
export async function youtubeKeyConfigured() {
  await loadSettings();
  return Boolean(env("YOUTUBE_API_KEY"));
}

/** Bluesky: the public profile API gives followers without signing in. */
async function blueskyFollowers(handle: string): Promise<FollowerReading> {
  const actor = handle.replace(/^@/, "");
  const response = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(actor)}`, { cache: "no-store", signal: AbortSignal.timeout(FOLLOWER_LOOKUP_TIMEOUT_MS) });
  if (!response.ok) return { ...NONE, note: `Bluesky did not return followers (${response.status}).` };
  const body = (await response.json()) as { followersCount?: number };
  return typeof body.followersCount === "number" ? { followers: body.followersCount, source: "bluesky_api", note: null } : NONE;
}

/** Why a network's follower count can't be read through Sozal's connection. */
export const FOLLOWER_GAPS: Record<string, string> = {
  INSTAGRAM: "Instagram followers aren't available through Post for Me.",
  FACEBOOK: "Facebook followers aren't shared through Post for Me.",
  X: "X followers need X's paid API (not wired in Sozal).",
  LINKEDIN: "LinkedIn shares no follower numbers through Post for Me; personal profiles have no analytics API at all.",
  THREADS: "Threads followers aren't available through Post for Me.",
  PINTEREST: "Pinterest followers aren't shared through Post for Me.",
  TIKTOK: "TikTok followers aren't shared through Post for Me.",
  TIKTOK_BUSINESS: "TikTok followers aren't shared through Post for Me.",
};

export async function readFollowers(account: { platform: string; username: string; platformUserId?: string | null }): Promise<FollowerReading> {
  try {
    if (account.platform === "YOUTUBE") return await youtubeFollowers({ channelId: account.platformUserId, username: account.username });
    if (account.platform === "BLUESKY") return await blueskyFollowers(account.username);
  } catch (error) {
    return { ...NONE, note: `Follower lookup failed: ${error instanceof Error ? error.message.slice(0, 120) : "unknown error"}` };
  }
  return { ...NONE, note: FOLLOWER_GAPS[account.platform] ?? null };
}
