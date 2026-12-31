/**
 * Account move against a real Postgres. Runs only when TEST_DATABASE_URL points at localhost (a throwaway database that
 * already has the migrations applied); otherwise it is skipped, so CI and normal `npm test` runs are unaffected.
 *
 *   TEST_DATABASE_URL=postgresql://test:test@localhost:5432/sozal_test pnpm test
 */
import assert from "node:assert/strict";
import test from "node:test";

import { stubModules } from "./testing/harness";

const url = process.env.TEST_DATABASE_URL ?? "";
const host = url ? new URL(url).hostname : "";
const local = host === "localhost" || host === "127.0.0.1";
if (url && !local) throw new Error("TEST_DATABASE_URL must point at localhost");

const MOVED = "Moved to another brand.";
const NOW = Date.now();
const day = 86_400_000;

test("a moved account takes its published history along and only its unsent posts stay behind", { skip: !local && "TEST_DATABASE_URL (localhost) not set" }, async () => {
  process.env.DATABASE_URL = url;
  stubModules({ "next/headers": { cookies: async () => ({}) }, "next/cache": { revalidatePath: () => undefined } });
  const { prisma } = await import("./db");
  const { placeExistingAccount } = await import("./account-move");

  const tag = `mv${NOW}`;
  const user = await prisma.user.create({ data: { email: `${tag}@example.test` } });
  const billing = await prisma.billingAccount.create({ data: { ownerUserId: user.id } });
  const wa = await prisma.workspace.create({ data: { name: "Brand A", slug: `${tag}-a`, postformeExternalId: `${tag}-a`, billingAccountId: billing.id } });
  const wb = await prisma.workspace.create({ data: { name: "Brand B", slug: `${tag}-b`, postformeExternalId: `${tag}-b`, billingAccountId: billing.id } });
  const wc = await prisma.workspace.create({ data: { name: "Brand C", slug: `${tag}-c`, postformeExternalId: `${tag}-c`, billingAccountId: billing.id } });
  await prisma.workspaceMember.create({ data: { workspaceId: wa.id, userId: user.id, role: "OWNER" } });

  try {
    const mk = (workspaceId: string, username: string, postformeAccountId: string | null) =>
      prisma.socialAccount.create({ data: { workspaceId, platform: "FACEBOOK", username, displayName: username, postformeAccountId } });
    const page = await mk(wa.id, "kroszvisa", `spc_${tag}`);
    const sibling = await mk(wa.id, "sibling", `spc_${tag}_sib`);
    const bOwn = await mk(wb.id, "bown", `spc_${tag}_b`);

    const post = (workspaceId: string, status: "PUBLISHED" | "FAILED" | "SCHEDULED" | "DRAFT" | "PUBLISHING", accountIds: string[], target: string, extra: Record<string, unknown> = {}) =>
      prisma.post.create({
        data: {
          workspaceId, status, timezone: "UTC", caption: `${status}-${target}`,
          scheduledAt: status === "PUBLISHED" || status === "FAILED" ? null : new Date(NOW + day),
          publishedAt: status === "PUBLISHED" ? new Date(NOW - day) : null,
          targets: { create: accountIds.map((socialAccountId) => ({ socialAccountId, status: target as never, ...(status === "PUBLISHED" ? { platformUrl: `https://x.test/${socialAccountId}`, likes: 7, views: 99 } : {}) })) },
          ...extra,
        },
        include: { targets: true },
      });

    // History: 3 published (one also on the sibling). Not yet sent: 2 scheduled (one also on the sibling), 1 draft, 1 failed (can be retried), 1 being sent.
    const published = [await post(wa.id, "PUBLISHED", [page.id], "PUBLISHED"), await post(wa.id, "PUBLISHED", [page.id], "PUBLISHED"), await post(wa.id, "PUBLISHED", [page.id, sibling.id], "PUBLISHED")];
    const failed = await post(wa.id, "FAILED", [page.id], "FAILED");
    const scheduled = [await post(wa.id, "SCHEDULED", [page.id], "SCHEDULED"), await post(wa.id, "SCHEDULED", [page.id, sibling.id], "SCHEDULED")];
    const draft = await post(wa.id, "DRAFT", [page.id], "PENDING");
    const sending = await post(wa.id, "PUBLISHING", [page.id], "PUBLISHING");
    const bPost = await post(wb.id, "PUBLISHED", [bOwn.id], "PUBLISHED");
    await prisma.accountStatSnapshot.create({ data: { workspaceId: wa.id, socialAccountId: page.id, status: "ok", followers: 1234 } });

    
    const allPosts = [...published, failed, ...scheduled, draft, sending, bPost].map((p) => p.id);
    const targetCount = () => prisma.postTarget.count({ where: { postId: { in: allPosts } } });
    const before = await targetCount();
    assert.equal(before, 11, "seeded targets: 4 published targets, 1 failed, 3 scheduled, 1 draft, 1 sending, 1 other brand");

    const remote = (workspaceId: string) => ({ platform: "FACEBOOK" as never, displayName: "Krosz Visa", username: "kroszvisa", health: "HEALTHY" as const, healthDetail: "connected", disconnectedAt: null, workspaceId });
    const sync = async (to: string) => {
      const rows = await prisma.socialAccount.findMany({ where: { postformeAccountId: `spc_${tag}` } });
      return placeExistingAccount(rows, to, remote(to));
    };

    /** Everything that must hold after every step. */
    const invariants = async (owner: string) => {
      assert.equal(await targetCount(), before, "no target lost or duplicated");
      const pairs = await prisma.postTarget.groupBy({ by: ["postId", "socialAccountId"], where: { postId: { in: allPosts } }, _count: true });
      assert.ok(pairs.every((pair) => pair._count === 1), "one target per post and account");
      // Published and failed history stays on the account itself, with its numbers.
      for (const p of published) {
        const targets = await prisma.postTarget.findMany({ where: { postId: p.id, socialAccountId: page.id } });
        assert.equal(targets.length, 1, `history ${p.id} still on the account`);
        assert.equal(targets[0].status, p.status);
        if (p.status === "PUBLISHED") assert.deepEqual([targets[0].likes, targets[0].views, targets[0].platformUrl], [7, 99, `https://x.test/${page.id}`]);
      }
      const account = await prisma.socialAccount.findUniqueOrThrow({ where: { id: page.id } });
      assert.equal(account.workspaceId, owner);
      assert.equal(await prisma.accountStatSnapshot.count({ where: { socialAccountId: page.id } }), 1, "account numbers follow the account");
      assert.equal(await prisma.socialAccount.count({ where: { postformeAccountId: `spc_${tag}` } }), 1, "only one row holds the live account id");
      // No unsent post points at an account of another brand, and nothing of brand B's was touched.
      const unsentTargets = await prisma.postTarget.findMany({ where: { status: { not: "PUBLISHED" }, postId: { in: allPosts } }, include: { post: true, socialAccount: true } });
      assert.deepEqual(unsentTargets.filter((t) => t.post.workspaceId !== t.socialAccount.workspaceId && t.post.status !== "PUBLISHING").map((t) => t.id), []);
      const b = await prisma.postTarget.findMany({ where: { postId: bPost.id } });
      assert.deepEqual(b.map((t) => [t.socialAccountId, t.status]), [[bOwn.id, "PUBLISHED"]]);
      const sibTargets = await prisma.postTarget.findMany({ where: { socialAccountId: sibling.id }, orderBy: { postId: "asc" } });
      assert.equal(sibTargets.length, 2, "the sibling account keeps both of its posts");
    };

    await invariants(wa.id);

    // Move A -> B.
    assert.equal(await sync(wb.id), "moved");
    await invariants(wb.id);
    const copy = await prisma.socialAccount.findFirstOrThrow({ where: { workspaceId: wa.id, healthDetail: MOVED, username: "kroszvisa" } });
    assert.equal(copy.health, "DISCONNECTED");
    assert.equal(copy.postformeAccountId, null);
    const onCopy = await prisma.postTarget.findMany({ where: { socialAccountId: copy.id } });
    assert.deepEqual(onCopy.map((t) => t.postId).sort(), [...scheduled.map((p) => p.id), draft.id, failed.id].sort(), "exactly the unsent and retryable failed posts moved to the copy");
    assert.equal((await prisma.postTarget.findMany({ where: { postId: sending.id } }))[0].socialAccountId, page.id, "a post being sent keeps its account");
    // No post of brand A can reach the moved account to publish.
    const sendable = await prisma.postTarget.count({ where: { socialAccountId: page.id, status: { in: ["PENDING", "SCHEDULED"] }, post: { workspaceId: wa.id } } });
    assert.equal(sendable, 0, "no unsent post of the old brand is aimed at the account now in the new brand");
    assert.equal(await prisma.notification.count({ where: { workspaceId: wa.id, kind: "ACCOUNT_DISCONNECTED" } }), 1);

    // Repeating the sync changes nothing.
    assert.equal(await sync(wb.id), "updated");
    await invariants(wb.id);
    assert.equal(await prisma.socialAccount.count({ where: { workspaceId: wa.id, healthDetail: MOVED } }), 1, "still a single leftover copy");

    // Move back B -> A: the unsent posts return, published history never left.
    assert.equal(await sync(wa.id), "moved");
    await invariants(wa.id);
    for (const p of [...scheduled, draft, failed]) assert.equal((await prisma.postTarget.findMany({ where: { postId: p.id, socialAccountId: page.id } })).length, 1, `post ${p.id} is back on the account`);
    assert.equal(await prisma.postTarget.count({ where: { socialAccount: { id: copy.id } } }), 0, "nothing is left on the copy");

    // Two moves at once to the same brand: one wins, nothing is lost or doubled.
    const same = await Promise.all([sync(wb.id), sync(wb.id)]);
    assert.equal(same.filter((result) => result === "moved").length, 1, "exactly one of two identical moves moves the row");
    await invariants(wb.id);
    assert.equal(await prisma.socialAccount.count({ where: { workspaceId: wa.id, healthDetail: MOVED } }), 1, "still a single leftover copy");

    // Two moves at once to different brands: one brand ends up with the account and the rules still hold.
    const [toA, toC] = await Promise.all([sync(wa.id), sync(wc.id)]);
    assert.equal([toA, toC].filter((result) => result === "moved").length, 1, "only one of two competing moves wins");
    const owner = (await prisma.socialAccount.findUniqueOrThrow({ where: { id: page.id } })).workspaceId;
    assert.ok([wa.id, wc.id].includes(owner));
    await invariants(owner);

    // And it comes home again with everything.
    await sync(wa.id);
    await invariants(wa.id);
    for (const p of [...scheduled, draft, failed]) assert.equal((await prisma.postTarget.findMany({ where: { postId: p.id, socialAccountId: page.id } })).length, 1, `post ${p.id} is home again`);
    assert.equal(await prisma.socialAccount.count({ where: { workspaceId: wa.id, healthDetail: MOVED } }), 1, "still a single leftover copy");
  } finally {
    await prisma.workspace.deleteMany({ where: { id: { in: [wa.id, wb.id, wc.id] } } });
    await prisma.user.delete({ where: { id: user.id } });
    await prisma.$disconnect();
  }
});
