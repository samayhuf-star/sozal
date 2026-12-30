import "server-only";

import { currentProblem, REMOVED_BY_YOU } from "@/lib/account-health";
import { badgeFullLabel } from "@/lib/platform-badge";
import { prisma } from "@/lib/db";
import { summaryWindow, type AttentionItem, type BrandRow, type SummaryData, type SummaryPost, type UpcomingPost } from "@/lib/daily-summary/format";

const UNHEALTHY = ["RECONNECT", "DISCONNECTED", "ERROR", "EXPIRING"] as const;
const HEALTH_TEXT: Record<string, string> = {
  RECONNECT: "needs to be reconnected",
  DISCONNECTED: "is disconnected",
  ERROR: "has a connection error",
  EXPIRING: "token is expiring soon",
};

const PROBLEM_TEXT = { login: "needs to be reconnected", locked: "was locked by the network. Log in there and unlock it" };

/** Every post target from the last 24 hours (all brands), the next 24 hours of scheduled ones, and what needs attention. */
export async function loadSummaryData(now: Date): Promise<SummaryData> {
  const w = summaryWindow(now);
  const inWindow = { gte: w.start, lte: w.end };

  const [targets, upcomingTargets, workspaces, badAccounts] = await Promise.all([
    prisma.postTarget.findMany({
      where: {
        status: { in: ["PUBLISHED", "FAILED"] },
        post: { OR: [{ publishedAt: inWindow }, { publishedAt: null, scheduledAt: inWindow }] },
      },
      include: { post: { include: { workspace: { select: { name: true } } } }, socialAccount: { select: { platform: true, displayName: true, username: true } } },
    }),
    prisma.postTarget.findMany({
      where: { status: { in: ["SCHEDULED", "PENDING"] }, post: { status: "SCHEDULED", scheduledAt: { gt: w.end, lte: w.upcomingEnd } } },
      include: { post: { include: { workspace: { select: { name: true } } } }, socialAccount: { select: { platform: true, displayName: true, username: true } } },
    }),
    prisma.workspace.findMany({
      select: { name: true, accounts: { where: { disconnectedAt: null, health: { not: "DISCONNECTED" } }, select: { id: true } } },
      orderBy: { name: "asc" },
    }),
    prisma.socialAccount.findMany({
      where: {
        AND: [
          // A login the network refuses can still be reported as healthy.
          { OR: [{ health: { in: [...UNHEALTHY] } }, { loginFailedAt: { not: null } }] },
          { OR: [{ health: { not: "DISCONNECTED" } }, { healthDetail: null }, { healthDetail: { not: REMOVED_BY_YOU } }] },
        ],
      },
      select: { platform: true, displayName: true, username: true, health: true, loginFailedAt: true, loginFailedReason: true, workspace: { select: { name: true } } },
    }),
  ]);

  const acct = (a: { displayName: string; username: string }) => a.displayName || a.username;
  const text = (p: { title: string | null; caption: string }, caption: string | null) => p.title || caption || p.caption;

  const posts: SummaryPost[] = targets
    .map((t) => ({
      brand: t.post.workspace.name,
      platform: badgeFullLabel(t.socialAccount.platform),
      account: acct(t.socialAccount),
      title: text(t.post, t.captionOverride),
      status: t.status === "PUBLISHED" ? ("PUBLISHED" as const) : ("FAILED" as const),
      error: t.failureReason ?? t.post.failureReason,
      at: t.post.publishedAt ?? t.post.scheduledAt ?? w.end,
      url: t.platformUrl,
      views: t.views,
      likes: t.likes,
    }))
    .sort((a, b) => a.at.getTime() - b.at.getTime());

  const upcoming: UpcomingPost[] = upcomingTargets
    .map((t) => ({
      brand: t.post.workspace.name,
      platform: badgeFullLabel(t.socialAccount.platform),
      account: acct(t.socialAccount),
      title: text(t.post, t.captionOverride),
      at: t.post.scheduledAt ?? w.upcomingEnd,
    }))
    .sort((a, b) => a.at.getTime() - b.at.getTime());

  const rows = new Map<string, BrandRow>();
  const row = (brand: string) => {
    let r = rows.get(brand);
    if (!r) rows.set(brand, (r = { brand, published: 0, failed: 0, scheduled: 0, accounts: 0 }));
    return r;
  };
  for (const ws of workspaces) row(ws.name).accounts += ws.accounts.length;
  for (const p of posts) row(p.brand)[p.status === "PUBLISHED" ? "published" : "failed"] += 1;
  for (const p of upcoming) row(p.brand).scheduled += 1;
  const brands = [...rows.values()].filter((b) => b.published || b.failed || b.scheduled || b.accounts).sort((a, b) => a.brand.localeCompare(b.brand));

  const attention: AttentionItem[] = [
    ...badAccounts.map((a) => {
      const problem = currentProblem(a);
      return { brand: a.workspace.name, text: `${badgeFullLabel(a.platform)} account ${acct(a)} ${problem ? PROBLEM_TEXT[problem] : (HEALTH_TEXT[a.health] ?? a.health)}.` };
    }),
    ...posts.filter((p) => p.status === "FAILED").map((p) => ({ brand: p.brand, text: `Failed post on ${p.platform} / ${p.account}: ${p.error || "no reason recorded"}` })),
  ];

  return { generatedAt: now, posts, upcoming, brands, attention };
}
