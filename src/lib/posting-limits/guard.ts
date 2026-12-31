import "server-only";

import { prisma } from "@/lib/db";
import rulesFile from "@/lib/posting-limits/rules.json";
import { parseRules, type PostFacts, type Rules } from "@/lib/posting-limits/core";
import { guardedCreatePost, type GuardDeps } from "@/lib/posting-limits/guard-core";
import type { CreateRemotePostInput, PostForMeAdapter } from "@/lib/postforme/types";

export { PostingBlockedError } from "@/lib/posting-limits/guard-core";

const dbDeps: GuardDeps = {
  now: () => new Date(),
  loadRules: () => {
    try {
      return parseRules(rulesFile);
    } catch {
      return null;
    }
  },
  async loadPost(postId, ids) {
    const post = await prisma.post.findUnique({
      where: { id: postId },
      include: { workspace: { select: { name: true, slug: true } }, targets: { include: { socialAccount: true } } },
    });
    if (!post) return null;
    // Only the accounts this send reaches. A send to an id Sozal does not know is refused (see guardedCreatePost).
    const accounts = post.targets
      .filter((target) => target.socialAccount.postformeAccountId && ids.includes(target.socialAccount.postformeAccountId))
      .map((target) => ({
        id: target.socialAccount.postformeAccountId!,
        displayName: target.socialAccount.displayName,
        username: target.socialAccount.username,
        captionOverride: target.captionOverride,
        linkUrl: target.linkUrl,
      }));
    return { approvedAt: post.approvedAt, caption: post.caption, title: post.title, brandName: post.workspace.name, brandSlug: post.workspace.slug, accounts };
  },
  async loadHistory(postId, ids, now, rules) {
    try {
      const lookback = Math.max(72 * 3_600_000, rules.minGapMs + 24 * 3_600_000);
      const rows = await prisma.post.findMany({
        where: {
          id: { not: postId },
          postformePostId: { not: null },
          OR: [{ updatedAt: { gte: new Date(now.getTime() - lookback) } }, { scheduledAt: { gte: new Date(now.getTime() - lookback) } }],
          targets: { some: { socialAccount: { postformeAccountId: { in: ids } } } },
        },
        select: { publishedAt: true, scheduledAt: true, updatedAt: true, targets: { select: { socialAccount: { select: { postformeAccountId: true } } } } },
      });
      const map = new Map<string, Date[]>(ids.map((id) => [id, []]));
      for (const row of rows) {
        const at = row.publishedAt ?? row.scheduledAt ?? row.updatedAt;
        for (const target of row.targets) {
          const id = target.socialAccount.postformeAccountId;
          if (id && map.has(id)) map.get(id)!.push(at);
        }
      }
      return map;
    } catch (error) {
      console.error("[sozal] posting limits: history unreadable", error instanceof Error ? error.message : "");
      return null;
    }
  },
};

async function recordSend(postId: string, remoteId: string) {
  await prisma.post.update({ where: { id: postId }, data: { postformePostId: remoteId } });
}

export function withPostingLimits(adapter: PostForMeAdapter): PostForMeAdapter {
  return new Proxy(adapter, {
    get(target, prop, receiver) {
      if (prop === "createPost") return (input: CreateRemotePostInput) => guardedCreatePost(input, (value) => target.createPost(value), dbDeps, recordSend);
      return Reflect.get(target, prop, receiver);
    },
  });
}
