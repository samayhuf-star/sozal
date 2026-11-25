import "server-only";

import { env } from "@/lib/env";
import type { CreateRemotePostInput, PostForMeAdapter, RemoteAccount, RemoteResult } from "@/lib/postforme/types";

const BASE = "https://api.postforme.dev";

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
  const body = text ? (JSON.parse(text) as unknown) : null;
  if (!response.ok) {
    throw new Error(`Post for Me ${response.status}: ${text.slice(0, 400)}`);
  }
  return body as T;
}

function asAccount(value: unknown): RemoteAccount | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const id = String(record.id ?? "");
  if (!id) return null;
  const username = String(record.username ?? record.handle ?? record.display_name ?? record.displayName ?? "account");
  return {
    id,
    platform: String(record.platform ?? "unknown"),
    displayName: String(record.display_name ?? record.displayName ?? username),
    username: username.replace(/^@/, ""),
    avatarUrl: typeof record.avatar_url === "string" ? record.avatar_url : typeof record.profile_image_url === "string" ? record.profile_image_url : null,
    externalId: typeof record.external_id === "string" ? record.external_id : null,
    status: typeof record.status === "string" ? record.status : null,
  };
}

function listFrom(body: unknown): RemoteAccount[] {
  const root = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const rows = Array.isArray(body) ? body : Array.isArray(root.data) ? root.data : Array.isArray(root.social_accounts) ? root.social_accounts : [];
  return rows.map(asAccount).filter((account): account is RemoteAccount => Boolean(account));
}

export const liveAdapter: PostForMeAdapter = {
  mode: "live",
  async createAuthUrl({ platform, externalId }) {
    const body = await request<{ url?: string; auth_url?: string }>("/v1/social-accounts/auth-url", {
      method: "POST",
      body: JSON.stringify({
        platform,
        external_id: externalId,
        permissions: ["posts", "feeds"],
      }),
    });
    const url = body.url ?? body.auth_url;
    if (!url) throw new Error("Post for Me did not return a connect URL.");
    return { url };
  },
  async listAccounts() {
    const body = await request<unknown>("/v1/social-accounts");
    return listFrom(body);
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
    const body = await request<Record<string, unknown>>("/v1/social-posts", {
      method: "POST",
      body: JSON.stringify({
        caption: input.caption,
        scheduled_at: input.scheduledAt,
        social_accounts: input.accountIds,
        media: input.mediaUrls.map((url) => ({ url })),
        external_id: input.postId,
        account_configurations: input.captionOverrides.map((item) => ({
          social_account_id: item.accountId,
          configuration: { caption: item.caption },
        })),
        platform_configurations: input.title
          ? { youtube: { title: input.title, privacy_status: "public" } }
          : undefined,
      }),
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
};

function numberOrNull(value: unknown) {
  return typeof value === "number" ? value : null;
}
