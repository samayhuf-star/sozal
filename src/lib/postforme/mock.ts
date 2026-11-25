import "server-only";

import { createHash } from "crypto";

import type { CreateRemotePostInput, PostForMeAdapter, RemoteResult } from "@/lib/postforme/types";

function metric(seed: string, span: number) {
  const hash = createHash("sha256").update(seed).digest();
  return hash[0] % span;
}

export const mockAdapter: PostForMeAdapter = {
  mode: "mock",
  async createAuthUrl({ platform, externalId }) {
    return { url: `/dashboard/accounts?connect=${encodeURIComponent(platform)}&workspace=${encodeURIComponent(externalId)}` };
  },
  async listAccounts() {
    return [];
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
    return { id: `mock_${input.postId}`, results };
  },
  async getFeedMetrics() {
    return [];
  },
};
