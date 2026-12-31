import { decide, type Decision, type PostFacts, type Rules } from "@/lib/posting-limits/core";
import type { CreateRemotePostInput, CreatedRemotePost } from "@/lib/postforme/types";

export class PostingBlockedError extends Error {
  constructor(readonly code: string, reason: string) {
    super(reason);
    this.name = "PostingBlockedError";
  }
}

export type GuardDeps = {
  now: () => Date;
  loadRules: () => Rules | null;
  loadPost: (postId: string, postformeAccountIds: string[]) => Promise<PostFacts | null>;
  /** Null when the history cannot be read. */
  loadHistory: (postId: string, postformeAccountIds: string[], now: Date, rules: Rules) => Promise<Map<string, Date[]> | null>;
};

/** Decide whether this exact send may reach Post for Me. Never throws: any failure is a refusal. */
export async function checkSend(input: CreateRemotePostInput, deps: GuardDeps): Promise<Decision> {
  try {
    const now = deps.now();
    const rules = deps.loadRules();
    const post = rules ? await deps.loadPost(input.postId, input.accountIds) : null;
    // Every account in the send must be known to Sozal, otherwise it could dodge the per-account and brand checks.
    if (post && new Set(post.accounts.map((a) => a.id)).size !== new Set(input.accountIds).size) {
      return { ok: false, code: "NO_ACCOUNTS", reason: "An account in this send is not known to Sozal, so nothing is sent." };
    }
    if (post) post.extraText = [...input.captionOverrides.map((item) => item.caption), input.title ?? "", input.caption];
    const sendTimes = [now];
    if (input.scheduledAt) sendTimes.push(new Date(input.scheduledAt));
    const history = rules && post ? await deps.loadHistory(input.postId, input.accountIds, now, rules) : null;
    return decide({ rules, post, history, sendTimes });
  } catch (error) {
    console.error("[sozal] posting limits: check failed", error instanceof Error ? error.message : "");
    return { ok: false, code: "HISTORY_UNREADABLE", reason: "The posting check could not finish, so nothing is sent." };
  }
}

// Sends that touch the same account run one at a time inside this server, and the send is written down
// before the next check reads the history. (One server process is assumed; see the pull request notes.)
const tails = new Map<string, Promise<unknown>>();

async function serialised<T>(keys: string[], work: () => Promise<T>): Promise<T> {
  const sorted = [...new Set(keys)].sort();
  const run = async (index: number): Promise<T> => {
    if (index >= sorted.length) return work();
    const key = sorted[index];
    const previous = tails.get(key) ?? Promise.resolve();
    const mine = previous.catch(() => undefined).then(() => run(index + 1));
    tails.set(key, mine);
    try {
      return await mine;
    } finally {
      if (tails.get(key) === mine) tails.delete(key);
    }
  };
  return run(0);
}

export async function guardedCreatePost(
  input: CreateRemotePostInput,
  send: (input: CreateRemotePostInput) => Promise<CreatedRemotePost>,
  deps: GuardDeps,
  recordSend: (postId: string, remoteId: string) => Promise<void>,
): Promise<CreatedRemotePost> {
  return serialised(input.accountIds, async () => {
    const decision = await checkSend(input, deps);
    if (!decision.ok) {
      console.warn("[sozal] posting limits: send refused", { postId: input.postId, code: decision.code });
      throw new PostingBlockedError(decision.code, decision.reason);
    }
    const created = await send(input);
    // Written down before the lock is released so the next check sees it.
    if (created.id) await recordSend(input.postId, created.id).catch((error) => console.error("[sozal] posting limits: could not record send", error instanceof Error ? error.message : ""));
    return created;
  });
}

