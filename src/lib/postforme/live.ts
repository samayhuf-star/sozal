import "server-only";

import { env } from "@/lib/env";
import type { AccountList, CreateRemotePostInput, PostForMeAdapter, RemoteAccount, RemoteAccountStats, RemoteResult } from "@/lib/postforme/types";

const BASE = "https://api.postforme.dev";

export class PostForMeError extends Error {
  status: number;
  body: string;
  constructor(status: number, body: string) {
    const safe = redactUpstream(body);
    super(status ? `Post for Me ${status}: ${safe}` : safe);
    this.name = "PostForMeError";
    this.status = status;
    this.body = safe;
  }
}

export function redactUpstream(text: string) {
  return text
    .replace(/bearer\s+[^\s"'\\]+/gi, "bearer [redacted]")
    .replace(/(["']?(?:api[_-]?key|access_token|refresh_token|client_secret|secret|authorization|password|token)["']?\s*[:=]\s*["']?)[^"'\s,}\]]+/gi, "$1[redacted]")
    .slice(0, 400);
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const key = env("POSTFORME_API_KEY");
  if (!key) throw new Error("POSTFORME_API_KEY is not set.");
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      body = null;
    }
  }
  if (!response.ok) {
    throw new PostForMeError(response.status, text);
  }
  return body as T;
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

function nextCursor(body: unknown) {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  const meta = record.meta && typeof record.meta === "object" ? (record.meta as Record<string, unknown>) : {};
  const paging = record.paging && typeof record.paging === "object" ? (record.paging as Record<string, unknown>) : {};
  const value = record.next_cursor ?? record.nextCursor ?? meta.next_cursor ?? paging.next;
  return typeof value === "string" && value ? value : null;
}

export const liveAdapter: PostForMeAdapter = {
  mode: "live",
  async createAuthUrl({ platform, externalId, redirectUrl, forceReauth, platformData }) {
    const body: Record<string, unknown> = {
      platform,
      external_id: externalId,
      permissions: ["posts", "feeds"],
    };
    if (forceReauth) body.force_reauth = true;
    const data =
      platformData ??
      (platform === "instagram" ? { instagram: { connection_type: "instagram" } } : undefined);
    if (data) body.platform_data = data;
    if (!redirectUrl) return authUrl(body);
    try {
      return await authUrl({ ...body, redirect_url_override: redirectUrl });
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (!/redirect/i.test(message)) throw error;
      return authUrl(body);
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
    if (input.title) payload.platform_configurations = { youtube: { title: input.title, privacy_status: "public" } };
    const body = await request<Record<string, unknown>>("/v1/social-posts", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    const id = String(body.id ?? "");
    return { id, results: [] };
  },
  async getFeedMetrics(accountId) {
    const body = await request<unknown>(`/v1/social-account-feeds/${accountId}?expand=metrics`);
    const root = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const posts = Array.isArray(root.posts) ? root.posts : [];
    return posts.map((post) => {
      const record = post as Record<string, unknown>;
      const metrics = (record.metrics ?? {}) as Record<string, unknown>;
      return {
        status: "success",
        platformUrl: typeof (record.post_info as Record<string, unknown> | undefined)?.url === "string"
          ? String((record.post_info as Record<string, unknown>).url)
          : null,
        metrics: {
          likes: numberOrNull(metrics.likes ?? metrics.reactions_like),
          comments: numberOrNull(metrics.comments),
          views: numberOrNull(metrics.views ?? metrics.impressions ?? metrics.media_views),
          shares: numberOrNull(metrics.shares),
        },
      } satisfies RemoteResult;
    });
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

function numberOrNull(value: unknown) {
  return typeof value === "number" ? value : null;
}
