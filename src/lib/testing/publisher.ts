/** Test-only: the real publisher on an in-memory database, with a scripted Post for Me and recorded notifications. */
import type { CreateRemotePostInput, CreatedRemotePost, PostForMeAdapter } from "@/lib/postforme/types";

import { FakeDb, stubModules } from "./harness";

export function publisherHarness() {
  const db = new FakeDb();
  const sent: CreateRemotePostInput[] = [];
  const emails: { to: string; subject: string; text: string }[] = [];
  let remoteId = 1;
  const adapter: Partial<PostForMeAdapter> & { mode: "live" } = {
    mode: "live",
    async createPost(input): Promise<CreatedRemotePost> {
      sent.push(input);
      return { id: `sp_${remoteId++}`, results: [] };
    },
    async getPostResults() {
      return [];
    },
  };
  stubModules({
    "@/lib/db": { prisma: db.client() },
    "@/lib/jobs/queue": { cancelPublish: async () => undefined, enqueuePublish: async () => "job" },
    "@/lib/postforme": { postForMe: () => adapter },
    "@/lib/youtube/gate": { isPostYoutubeApproved: async () => true, youtubeUploadExtras: async () => undefined },
    "@/lib/email": {
      sendEmail: async (input: { to: string; subject: string; text: string }) => {
        emails.push(input);
        return { delivered: true };
      },
    },
  });
  const brand = (id: string) => db.add("workspace", { id, name: `Brand ${id}`, postformeExternalId: id });
  const account = (id: string, workspaceId: string, data: Record<string, unknown> = {}) =>
    db.add("socialAccount", { id, workspaceId, postformeAccountId: `spc_${id}`, username: id, displayName: id, ...data });
  /** A post due a minute ago with one SCHEDULED target per account. */
  const duePost = (id: string, workspaceId: string, accountIds: string[], data: Record<string, unknown> = {}) => {
    db.add("post", { id, workspaceId, caption: `caption ${id}`, status: "SCHEDULED", scheduledAt: new Date(Date.now() - 60_000), ...data });
    for (const socialAccountId of accountIds) db.add("postTarget", { id: `${id}:${socialAccountId}`, postId: id, socialAccountId, status: "SCHEDULED" });
  };
  const target = (postId: string, accountId: string) => db.get("postTarget", `${postId}:${accountId}`);
  return { db, adapter, sent, emails, brand, account, duePost, target };
}
