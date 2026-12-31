import "server-only";

import { createHash } from "crypto";

import type { CreateRemotePostInput, PostForMeAdapter, RemotePost, RemoteResult } from "@/lib/postforme/types";

function metric(seed: string, span: number) {
  const hash = createHash("sha256").update(seed).digest();
  return hash[0] % span;
}

/** Demo posts of this process, so Retry can look an earlier try up like the live adapter does. */
const demoPosts = new Map<string, { post: RemotePost; results: RemoteResult[] }>();

export const mockAdapter: PostForMeAdapter = {
  mode: "mock",
  async createAuthUrl() {
    return { url: "/dashboard/accounts" };
  },
  async listAccounts() {
    return { accounts: [], complete: true };
  },
  async getAccount() {
    return null;
  },
  async updateExternalId() {},
  async disconnectAccount() {},
  async createPost(input: CreateRemotePostInput) {
    const fail = input.caption.includes("[[fail]]") || input.captionOverrides.some((item) => item.caption.includes("[[fail]]"));
    const results: RemoteResult[] = input.accountIds.map((accountId, index) => {
      if (fail) {
        return {
          accountId,
          status: "failed",
          error: "The network rejected this post. Check the media and try again.",
        };
      }
      return {
        accountId,
        status: "success",
        platformUrl: null,
        metrics: {
          likes: 12 + metric(`${input.postId}:${accountId}:likes`, 80) + index,
          comments: metric(`${input.postId}:${accountId}:comments`, 18),
          views: 200 + metric(`${input.postId}:${accountId}:views`, 1800),
          shares: metric(`${input.postId}:${accountId}:shares`, 24),
        },
      };
    });
    const id = `mock_${input.postId}`;
    demoPosts.set(id, { post: { id, status: "processed", createdAt: new Date(), accountIds: input.accountIds }, results });
    return { id, results };
  },
  async findPosts(postId) {
    const demo = demoPosts.get(`mock_${postId}`);
    return demo ? [demo.post] : [];
  },
  async getFeedMetrics() {
    return [];
  },
  // Demo numbers for local development only (no Post for Me key). Lifetime values grow by day.
  async getAccountFeed(accountId: string) {
    const day = Math.floor(Date.now() / 86_400_000);
    const posts = Array.from({ length: 6 }, (_, index) => {
      const id = `${accountId}-mock-${index}`;
      const postedAt = new Date(Date.now() - (index * 5 + 1) * 86_400_000).toISOString();
      const growth = Math.max(1, day % 1000);
      return {
        id,
        url: null,
        caption: `Demo post ${index + 1}`,
        postedAt,
        metrics: {
          views: 100 + metric(`${id}:v`, 900) + growth,
          likes: 5 + metric(`${id}:l`, 60),
          comments: metric(`${id}:c`, 12),
          shares: metric(`${id}:s`, 8),
        },
      };
    });
    return { posts, complete: true };
  },
  async getPostResults(id) {
    return demoPosts.get(id)?.results ?? [];
  },
  async getAccountStats() {
    return null;
  },
};
