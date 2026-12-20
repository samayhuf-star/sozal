/** Pure helpers for the multi-channel My Channels feature: channel keys, input parsing, list merging (no server-only, unit tested). */

export type ChannelKind = "oauth" | "public";

/** One YouTube channel a brand has added: connected through Google (oauth) or added by handle/link (public). */
export interface ChannelListItem {
  key: string;
  kind: ChannelKind;
  /** SocialAccount.id (oauth) or YoutubePublicChannel.id (public). */
  id: string;
  workspaceId: string;
  brandName: string;
  name: string;
  handle: string | null;
  avatarUrl: string | null;
  /** UC… id when known (public channels always have it). */
  channelId: string | null;
  health: string;
}

export const MAX_PUBLIC_CHANNELS_PER_BRAND = 25;

const KEY_PATTERN = /^(acct|pub):([A-Za-z0-9_-]{6,40})$/;

export function channelKey(kind: ChannelKind, id: string) {
  return kind === "oauth" ? `acct:${id}` : `pub:${id}`;
}

export function parseChannelKey(raw: string | null | undefined): { kind: ChannelKind; id: string } | null {
  if (!raw) return null;
  const match = KEY_PATTERN.exec(raw.trim());
  if (!match) return null;
  return { kind: match[1] === "acct" ? "oauth" : "public", id: match[2] };
}

export type ChannelInput =
  | { ok: true; channelId: string }
  | { ok: true; handle: string }
  | { ok: true; legacy: { type: "c" | "user"; name: string } }
  | { ok: false; error: string };

const CHANNEL_ID = /^UC[\w-]{22}$/;
const HANDLE = /^[\w.\-]{3,30}$/;

/** Accepts @handle, a bare handle, a UC… channel id, or a youtube.com channel link (/@handle, /channel/UC…, /c/name, /user/name). */
export function parseChannelInput(raw: string): ChannelInput {
  const text = (raw ?? "").trim();
  if (!text) return { ok: false, error: "Enter a YouTube @handle or channel link." };
  if (text.length > 300) return { ok: false, error: "That link is too long." };
  if (CHANNEL_ID.test(text)) return { ok: true, channelId: text };
  if (/^@/.test(text)) {
    const handle = text.slice(1);
    return HANDLE.test(handle) ? { ok: true, handle } : { ok: false, error: "That @handle does not look right." };
  }
  if (/^[\w.\-]+$/.test(text) && !text.includes(".") ) {
    return HANDLE.test(text) ? { ok: true, handle: text } : { ok: false, error: "That handle does not look right." };
  }
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return { ok: false, error: "Enter a YouTube @handle or channel link." };
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
  if (host !== "youtube.com") return { ok: false, error: "Only youtube.com channel links can be added." };
  const parts = url.pathname.split("/").filter(Boolean).map((part) => decodeURIComponent(part));
  const [first, second] = parts;
  if (first?.startsWith("@")) {
    const handle = first.slice(1);
    return HANDLE.test(handle) ? { ok: true, handle } : { ok: false, error: "That @handle does not look right." };
  }
  if (first === "channel" && second && CHANNEL_ID.test(second)) return { ok: true, channelId: second };
  if ((first === "c" || first === "user") && second && /^[\w.\-]{1,100}$/.test(second)) return { ok: true, legacy: { type: first, name: second } };
  if (first === "watch" || first === "shorts" || first === "playlist" || first === "live") {
    return { ok: false, error: "That is a video or playlist link. Paste the channel link or @handle instead." };
  }
  return { ok: false, error: "That does not look like a YouTube channel link." };
}

function normHandle(value: string | null | undefined) {
  return (value ?? "").trim().replace(/^@/, "").toLowerCase();
}

function slug(value: string | null | undefined) {
  return (value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * True when a quick-added channel is the same channel as a Google-connected account of the same brand: same channel id,
 * same handle, or the account name ("Build with Samay") is the handle ("@buildwithsamay").
 */
export function isSameChannel(
  account: Pick<ChannelListItem, "workspaceId" | "channelId" | "handle" | "name">,
  other: Pick<ChannelListItem, "workspaceId" | "channelId" | "handle" | "name">,
) {
  if (account.workspaceId !== other.workspaceId) return false;
  if (account.channelId && other.channelId && account.channelId === other.channelId) return true;
  const accountHandle = normHandle(account.handle);
  const otherHandle = normHandle(other.handle);
  if (accountHandle && accountHandle === otherHandle) return true;
  const accountName = slug(account.name);
  if (accountName.length >= 3 && (accountName === slug(otherHandle) || accountName === slug(other.name))) return true;
  return false;
}

/**
 * Merge connected (Google) channels with quick-added public ones. A public channel that is already
 * connected through Google (same channel id, or same handle in the same brand) is hidden so a channel never shows twice.
 */
export function mergeChannelList(oauth: ChannelListItem[], publics: ChannelListItem[]): ChannelListItem[] {
  const shadowed = (item: ChannelListItem) => oauth.some((account) => isSameChannel(account, item));
  return [...oauth, ...publics.filter((item) => !shadowed(item))];
}

/** The requested channel when it is in the list, otherwise null (callers then fall back to the default channel). */
export function pickActiveKey(items: ChannelListItem[], requested: string | null | undefined): string | null {
  if (requested && items.some((item) => item.key === requested)) return requested;
  return null;
}

/** Channels of a brand never leak across brands: only keys whose workspace is allowed can be opened. */
export function canOpenChannel(item: Pick<ChannelListItem, "workspaceId"> | null | undefined, allowedWorkspaceIds: string[]) {
  return Boolean(item && allowedWorkspaceIds.includes(item.workspaceId));
}

export interface PublicVideoItem {
  id: string;
  title: string;
  views: number | null;
  isShort: boolean;
  durationText: string | null;
  postedText: string | null;
}
