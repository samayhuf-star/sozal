/** Matching a stored post to a network feed item (pure, unit tested). */

export function normalizePostUrl(value: string | null | undefined) {
  if (!value) return null;
  return value.replace(/^https?:\/\/(www\.|m\.|mobile\.|web\.)?/i, "").replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase() || null;
}

const FACEBOOK_HOST = /^(?:[a-z0-9-]+\.)*(?:facebook\.com|fb\.com|fb\.watch|fb\.me)$/i;

/**
 * The numeric post/video id inside any Facebook URL form:
 * /videos/<id>, /<page>/videos/<id>, /reel/<id>, /reels/<id>, /watch/?v=<id>,
 * /<page>/posts/<id>, /permalink.php?story_fbid=<id>&id=<page>, /photo?fbid=<id>.
 * Returns null for non-Facebook URLs or URLs with no long numeric id (e.g. pfbid... posts).
 */
export function facebookPostId(value: string | null | undefined): string | null {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
  if (!FACEBOOK_HOST.test(url.hostname)) return null;
  for (const key of ["v", "story_fbid", "fbid", "video_id"]) {
    const found = url.searchParams.get(key);
    if (found && /^\d{6,}$/.test(found)) return found;
  }
  const numeric = url.pathname.split("/").filter((part) => /^\d{8,}$/.test(part));
  return numeric.length ? numeric[numeric.length - 1] : null;
}

const YOUTUBE_HOST = /^(?:[a-z0-9-]+\.)*(?:youtube\.com|youtube-nocookie\.com)$/i;
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

/**
 * The video id inside any YouTube URL form: /watch?v=<id>, youtu.be/<id>, /shorts/<id>,
 * /embed/<id>, /live/<id>, /v/<id>. YouTube ids are case-sensitive, so the id is kept as-is.
 * Returns null for non-YouTube URLs or URLs without a video id.
 */
export function youtubeVideoId(value: string | null | undefined): string | null {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  let id: string | null = null;
  if (host === "youtu.be" || host.endsWith(".youtu.be")) {
    id = url.pathname.split("/").filter(Boolean)[0] ?? null;
  } else if (YOUTUBE_HOST.test(host)) {
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] === "watch" || parts.length === 0) id = url.searchParams.get("v");
    else if (["shorts", "embed", "live", "v"].includes(parts[0] ?? "")) id = parts[1] ?? null;
  }
  return id && YOUTUBE_ID.test(id) ? id : null;
}

/**
 * Stable keys for one stored/feed URL: the normalised URL plus a numeric id when one can be extracted.
 * YouTube keeps the video id in the query string (/watch?v=<id>), which normalisation drops, so a
 * YouTube video is keyed only by its video id; otherwise every /watch URL would look like the same post.
 */
export function postKeys(value: string | null | undefined): string[] {
  const keys: string[] = [];
  const youtube = youtubeVideoId(value);
  if (youtube) return [`yt:${youtube}`];
  const url = normalizePostUrl(value);
  if (url) keys.push(`url:${url}`);
  const id = facebookPostId(value);
  if (id) keys.push(`fb:${id}`);
  return keys;
}

/** True when two URLs point at the same post: same URL, or the same Facebook numeric id. */
export function sameStoredPost(a: string | null | undefined, b: string | null | undefined) {
  const left = postKeys(a);
  if (left.length === 0) return false;
  const right = new Set(postKeys(b));
  return left.some((key) => right.has(key));
}
