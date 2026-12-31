import "server-only";

import { fitTitle } from "@/lib/youtube/metadata-rules";
import { env } from "@/lib/env";
import { failureText, GENERIC_FAILURE, redactUpstream } from "@/lib/postforme/error-text";
import { nextCursor } from "@/lib/postforme/cursor";
import { retryRateLimited } from "@/lib/postforme/rate-limit";
import { loadSettings } from "@/lib/settings";
import { POSTFORME_TIMEOUT_MS } from "@/lib/timeout";
import type {
  AccountFeed,
  AccountList,
  FeedPost,
  CreateRemotePostInput,
  PostForMeAdapter,
  PostForMePlatformData,
  RemoteAccount,
  RemoteAccountStats,
  RemotePost,
  RemoteResult,
} from "@/lib/postforme/types";

const BASE = "https://api.postforme.dev";

export class PostForMeError extends Error {
  status: number;
  body: string;
  /** Seconds Post for Me asked us to wait, when it said so. */
  retryAfter: number | null;
  constructor(status: number, body: string, retryAfter: number | null = null) {
    const safe = redactUpstream(body);
    super(status ? `Post for Me ${status}: ${safe}` : safe);
    this.name = "PostForMeError";
    this.status = status;
    this.body = safe;
    this.retryAfter = retryAfter;
  }
}

export { redactUpstream, nextCursor };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  // The admin-saved key lives in the database. Load it before every call so a
  // restart never falls back to the server's environment key.
  await loadSettings();
  const key = env("POSTFORME_API_KEY");
  if (!key) throw new Error("POSTFORME_API_KEY is not set.");
  // Hard per-request limit: a stalled Post for Me connection must fail this call, not hang the caller
  // (e.g. the Analytics "Sync now" action) until undici's 5-minute default.
  const timeout = init?.signal ? null : AbortSignal.timeout(POSTFORME_TIMEOUT_MS);
  let response: Response;
  let text: string;
  try {
    response = await fetch(`${BASE}${path}`, {
    ...init,
    signal: init?.signal ?? timeout ?? undefined,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (response.status === 204) return undefined as T;
    text = await response.text();
  } catch (error) {
    if (timeout?.aborted) throw new Error(`Post for Me did not respond within ${POSTFORME_TIMEOUT_MS / 1000}s (${path.split("?")[0]}).`);
    throw error;
  }
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      body = null;
    }
  }
  if (!response.ok) {
    throw new PostForMeError(response.status, text, Number(response.headers.get("retry-after")) || null);
  }
  return body as T;
}

/**
 * Low-level read-only GET for the usage panel. Returns the parsed body and response headers,
 * with a hard timeout. Callers must aggregate before anything leaves the server.
 */
export async function postForMeGet(
  path: string,
  timeoutMs = 8000,
): Promise<{ status: number; body: unknown; headers: Headers }> {
  await loadSettings();
  const key = env("POSTFORME_API_KEY");
  if (!key) throw new Error("POSTFORME_API_KEY is not set.");
  const response = await fetch(`${BASE}${path}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      body = null;
    }
  }
  if (!response.ok) throw new PostForMeError(response.status, text);
  return { status: response.status, body, headers: response.headers };
}

function textOf(record: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function asAccount(value: unknown): RemoteAccount | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const id = String(record.id ?? "");
  if (!id) return null;
  const username = textOf(record, ["username", "handle", "display_name", "displayName", "name"]) ?? "account";
  return {
    id,
    platform: String(record.platform ?? "unknown"),
    displayName: textOf(record, ["display_name", "displayName", "name"]) ?? username,
    username: username.replace(/^@/, ""),
    avatarUrl: textOf(record, ["avatar_url", "profile_image_url", "profile_picture_url", "picture", "image_url", "avatar"]),
    externalId: textOf(record, ["external_id", "externalId"]),
    status: textOf(record, ["status", "connection_status", "access_token_status"]),
    platformUserId: textOf(record, ["user_id", "platform_user_id", "platform_id", "channel_id"]),
    tokenExpiresAt: textOf(record, ["access_token_expires_at", "token_expires_at", "expires_at", "refresh_token_expires_at"]),
  };
}

function listFrom(body: unknown): RemoteAccount[] {
  const root = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const rows = Array.isArray(body) ? body : Array.isArray(root.data) ? root.data : Array.isArray(root.social_accounts) ? root.social_accounts : [];
  return rows.map(asAccount).filter((account): account is RemoteAccount => Boolean(account));
}

async function authUrl(body: Record<string, unknown>) {
  const response = await request<{ url?: string; auth_url?: string }>("/v1/social-accounts/auth-url", {
    method: "POST",
    body: JSON.stringify(body),
  });
  const url = response.url ?? response.auth_url;
  if (!url) throw new PostForMeError(200, "The network did not return a connect link.");
  return { url };
}

/** Networks whose connect flow needs extra data from us. */
function defaultPlatformData(platform: string): PostForMePlatformData | undefined {
  if (platform === "instagram") return { instagram: { connection_type: "instagram" } };
  // Post for Me: company-page LinkedIn connections need "organization".
  if (platform === "linkedin") return { linkedin: { connection_type: "organization" } };
  return undefined;
}

/** Post for Me's force_reauth only re-prompts on Facebook. Google can be told to show its account chooser. */
function withAccountChooser(platform: string, url: string) {
  if (platform !== "youtube") return url;
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== "accounts.google.com") return url;
    parsed.searchParams.set("prompt", "select_account consent");
    return parsed.toString();
  } catch {
    return url;
  }
}

/** YouTube title (100 characters at most), real tags and the thumbnail. Null when there is nothing to set. */
export function youtubeConfiguration(input: Pick<CreateRemotePostInput, "title" | "youtube" | "mediaUrls">): Record<string, unknown> | null {
  const tags = input.youtube?.tags ?? [];
  const thumbnail = input.youtube?.thumbnailUrl ?? null;
  if (!input.title && tags.length === 0 && !thumbnail) return null;
  return {
    ...(input.title ? { title: fitTitle(input.title) } : {}),
    privacy_status: "public",
    ...(tags.length ? { tags } : {}),
    ...(thumbnail && input.mediaUrls.length ? { media: input.mediaUrls.map((url, index) => (index === 0 ? { url, thumbnail_url: thumbnail } : { url })) } : {}),
  };
}

/** Networks where Post for Me's own project redirect must be used. */
const NO_REDIRECT_OVERRIDE = new Set(["linkedin"]);

export const liveAdapter: PostForMeAdapter = {
  mode: "live",
  async createAuthUrl({ platform, externalId, redirectUrl, forceReauth, platformData }) {
    const body: Record<string, unknown> = {
      platform,
      external_id: externalId,
      permissions: ["posts", "feeds"],
    };
    if (forceReauth) body.force_reauth = true;
    const data = platformData ?? defaultPlatformData(platform);
    if (data) body.platform_data = data;
    const finish = async (result: { url: string }) => (forceReauth ? { url: withAccountChooser(platform, result.url) } : result);
    if (!redirectUrl || NO_REDIRECT_OVERRIDE.has(platform)) return finish(await authUrl(body));
    try {
      return await finish(await authUrl({ ...body, redirect_url_override: redirectUrl }));
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (!/redirect/i.test(message)) throw error;
      return finish(await authUrl(body));
    }
  },
  async listAccounts() {
    const accounts: AccountList["accounts"] = [];
    let cursor: string | null = null;
    let complete = true;
    for (let page = 0; page < 5; page += 1) {
      const path = cursor ? `/v1/social-accounts?cursor=${encodeURIComponent(cursor)}` : "/v1/social-accounts";
      const body = await request<unknown>(path);
      accounts.push(...listFrom(body));
      cursor = nextCursor(body);
      if (!cursor) return { accounts, complete };
    }
    complete = false;
    return { accounts, complete };
  },
  async getAccount(id) {
    const body = await request<unknown>(`/v1/social-accounts/${id}`);
    return asAccount(body);
  },
  async updateExternalId(id, externalId) {
    await request(`/v1/social-accounts/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ external_id: externalId }),
    });
  },
  async disconnectAccount(id) {
    await request(`/v1/social-accounts/${id}/disconnect`, { method: "POST" });
  },
  async createPost(input: CreateRemotePostInput) {
    const payload: Record<string, unknown> = {
      caption: input.caption,
      social_accounts: input.accountIds,
      media: input.mediaUrls.map((url) => ({ url })),
      external_id: input.postId,
      account_configurations: input.captionOverrides.map((item) => ({
        social_account_id: item.accountId,
        configuration: { caption: item.caption },
      })),
    };
    if (input.scheduledAt) payload.scheduled_at = input.scheduledAt;
    const youtube = youtubeConfiguration(input);
    if (youtube) payload.platform_configurations = { youtube };
    // A 429 means Post for Me refused the call and created nothing, so sending it again cannot double-post.
    const body = await retryRateLimited(() =>
      request<Record<string, unknown>>("/v1/social-posts", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    );
    const id = String(body.id ?? "");
    return { id, results: [] };
  },
  async findPosts(postId) {
    const body = await retryRateLimited(() => request<unknown>(`/v1/social-posts?external_id=${encodeURIComponent(postId)}&limit=100`));
    return remotePosts(body, postId);
  },
  async getAccountFeed(accountId, options) {
    return readAccountFeed(accountId, Math.max(1, Math.min(options?.maxPages ?? 10, 20)));
  },
  async getFeedMetrics(accountId) {
    // Walk several pages (one page used to hide every post past the first page) and parse rows with
    // feedPost, which reads `data` or `posts`, the URL from the row or post_info, and every metric key
    // each network uses (X nests its numbers under public_metrics).
    const { rows } = await readFeedRows(accountId, { maxPages: FEED_METRICS_MAX_PAGES });
    return rows
      .map((row, index) => feedPost(row, index))
      .filter((post): post is FeedPost => Boolean(post))
      .map((post) => ({
        status: "success",
        platformUrl: post.url,
        platformPostId: post.id,
        metrics: post.metrics,
      }) satisfies RemoteResult);
  },
  async getPostResults(remotePostId) {
    const body = await request<unknown>(`/v1/social-post-results?post_id=${encodeURIComponent(remotePostId)}&limit=100`);
    return remoteResults(body, remotePostId);
  },
  async getAccountStats(accountId) {
    const body = await request<unknown>(`/v1/social-account-feeds/${accountId}?expand=metrics`);
    const root = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const nested = [root.account, root.profile, root.metrics, root.stats].filter(
      (value): value is Record<string, unknown> => Boolean(value) && typeof value === "object",
    );
    const sources = [root, ...nested];
    const pick = (keys: string[]) => {
      for (const source of sources) {
        for (const key of keys) {
          const value = source[key];
          if (typeof value === "number" && Number.isFinite(value)) return value;
        }
      }
      return null;
    };
    const stats: RemoteAccountStats = {
      followers: pick(["followers", "follower_count", "followers_count"]),
      following: pick(["following", "following_count", "friends_count"]),
      postsCount: pick(["posts_count", "post_count", "media_count", "statuses_count"]),
    };
    return stats.followers === null && stats.following === null && stats.postsCount === null ? null : stats;
  },
};

/** Rows of a post lookup. An answer that is not a list, or holds other posts, cannot prove that this one was never sent. */
export function remotePosts(body: unknown, postId: string): RemotePost[] {
  const rows = Array.isArray(body) ? body : (body as { data?: unknown } | null)?.data;
  if (!Array.isArray(rows)) throw new Error("Post for Me did not return a list of posts.");
  return rows.map((row) => {
    const record = (row ?? {}) as Record<string, unknown>;
    if (record.external_id !== postId || typeof record.id !== "string") throw new Error("Post for Me returned a post that was not asked for.");
    const created = Date.parse(String(record.created_at ?? ""));
    const accounts = Array.isArray(record.social_accounts) ? record.social_accounts : [];
    return {
      id: record.id,
      status: String(record.status ?? "").toLowerCase(),
      createdAt: Number.isFinite(created) ? new Date(created) : null,
      accountIds: accounts.map((account) => (typeof account === "string" ? account : String((account as { id?: unknown } | null)?.id ?? ""))).filter(Boolean),
    };
  });
}

/** Results of one post. Read as "no result yet", a wrong answer would let a post that went out be sent again. */
export function remoteResults(body: unknown, remotePostId: string): RemoteResult[] {
  const root = body as { data?: unknown; results?: unknown } | null | undefined;
  const rows = [body, root?.data, root?.results].find(Array.isArray) as unknown[] | undefined;
  if (!rows) throw new Error("Post for Me did not return a list of results.");
  const out: RemoteResult[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    if (typeof record.post_id === "string" && record.post_id !== remotePostId) throw new Error("Post for Me returned results of another post.");
    const info = (record.platform_data ?? record.post_info ?? {}) as Record<string, unknown>;
    const success = record.success;
    const error = failureText(record.error, record.error_message, record.details, record.message);
    out.push({
      accountId: typeof record.social_account_id === "string" ? record.social_account_id : null,
      status: success === true ? "success" : success === false ? "failed" : "pending",
      error: success === false ? (error ?? GENERIC_FAILURE) : null,
      platformUrl: typeof info.url === "string" ? info.url : null,
      platformPostId: typeof info.id === "string" ? info.id : null,
    });
  }
  return out;
}

/** First key that holds a real number (some networks send numbers as strings). */
function firstNumber(record: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && /^\d+$/.test(value.trim())) return Number(value.trim());
  }
  return null;
}

export function feedPost(value: unknown, index: number): FeedPost | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const info = record.post_info && typeof record.post_info === "object" ? (record.post_info as Record<string, unknown>) : {};
  const metrics = record.metrics && typeof record.metrics === "object" ? (record.metrics as Record<string, unknown>) : {};
  // X (Twitter) nests its numbers under metrics.public_metrics; used only where the flat keys are missing.
  const pub = metrics.public_metrics && typeof metrics.public_metrics === "object" ? (metrics.public_metrics as Record<string, unknown>) : {};
  const url = textOf(record, ["platform_url", "url", "permalink"]) ?? textOf(info, ["url", "platform_url", "permalink"]);
  const id = textOf(record, ["platform_post_id", "id", "post_id"]) ?? textOf(info, ["id", "platform_post_id"]) ?? url ?? `row-${index}`;
  const shares = firstNumber(metrics, ["shares", "share_count", "reposts", "repost_count", "retweets", "retweet_count", "quotes"]);
  const retweets = firstNumber(pub, ["retweet_count"]);
  const quotes = firstNumber(pub, ["quote_count"]);
  const pubShares = retweets === null && quotes === null ? null : (retweets ?? 0) + (quotes ?? 0);
  return {
    id,
    url,
    caption: (textOf(record, ["caption", "text", "title", "description"]) ?? "").slice(0, 140),
    postedAt: textOf(record, ["posted_at", "published_at", "created_at", "timestamp"]) ?? textOf(info, ["posted_at", "published_at", "created_at"]),
    metrics: {
      views: firstNumber(metrics, ["views", "video_views", "impressions", "media_views", "plays", "impression_count", "view_count"]) ?? firstNumber(pub, ["impression_count"]),
      likes: firstNumber(metrics, ["likes", "like_count", "reactions_like", "favorite_count", "reactions"]) ?? firstNumber(pub, ["like_count"]),
      comments: firstNumber(metrics, ["comments", "comment_count", "replies", "reply_count"]) ?? firstNumber(pub, ["reply_count"]),
      shares: shares ?? pubShares,
    },
  };
}

const FEED_PAGE_DELAY_MS = 200;
const FEED_MAX_PAGES_CAP = 20;
/** Pages read for post metrics: 50 posts a page covers many weeks for an active account. */
const FEED_METRICS_MAX_PAGES = 4;

function rowsOf(body: unknown): unknown[] {
  const root = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  return Array.isArray(body) ? body : Array.isArray(root.data) ? root.data : Array.isArray(root.posts) ? root.posts : [];
}

/**
 * Walks every page of an account feed (cursor + has_more), de-duplicating rows by platform_post_id / id.
 * Waits ~200ms between pages to stay well under Post for Me's 5 requests/second limit.
 */
export async function readFeedRows(
  accountId: string,
  options?: { maxPages?: number; delayMs?: number },
): Promise<{ rows: Record<string, unknown>[]; complete: boolean }> {
  const maxPages = Math.max(1, Math.min(options?.maxPages ?? 10, FEED_MAX_PAGES_CAP));
  const delayMs = options?.delayMs ?? FEED_PAGE_DELAY_MS;
  const rows: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    if (page > 0 && delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    const query = new URLSearchParams({ expand: "metrics", limit: "50" });
    if (cursor) query.set("cursor", cursor);
    const body = await request<unknown>(`/v1/social-account-feeds/${encodeURIComponent(accountId)}?${query.toString()}`);
    let added = 0;
    rowsOf(body).forEach((row, index) => {
      if (!row || typeof row !== "object") return;
      const post = feedPost(row, rows.length + index);
      if (!post || seen.has(post.id)) return;
      seen.add(post.id);
      rows.push(row as Record<string, unknown>);
      added += 1;
    });
    cursor = nextCursor(body);
    // Stop when there is no next page, or a page brought nothing new (a cursor we can't follow).
    if (!cursor || added === 0) return { rows, complete: true };
  }
  return { rows, complete: false };
}

async function readAccountFeed(accountId: string, maxPages: number): Promise<AccountFeed> {
  const { rows, complete } = await readFeedRows(accountId, { maxPages });
  const posts = rows.map((row, index) => feedPost(row, index)).filter((post): post is FeedPost => Boolean(post));
  return { posts, complete };
}
