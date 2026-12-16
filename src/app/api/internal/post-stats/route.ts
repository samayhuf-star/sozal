import { NextResponse } from "next/server";

import { tokenOk } from "@/lib/provision";
import { prisma } from "@/lib/db";
import { withApi } from "@/lib/api-error";

export const dynamic = "force-dynamic";

function unauthorized() {
  return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
}

export const GET = withApi(async (request: Request) => {
  if (!(await tokenOk(request.headers.get("authorization")))) return unauthorized();

  const [workspaces, accounts, byBrandStatus, byStatus, posts] = await Promise.all([
    prisma.workspace.findMany({
      select: { id: true, name: true, slug: true, timezone: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.socialAccount.findMany({
      select: { workspaceId: true, platform: true, username: true, health: true, disconnectedAt: true },
    }),
    prisma.post.groupBy({ by: ["workspaceId", "status"], _count: true }),
    prisma.post.groupBy({ by: ["status"], _count: true }),
    prisma.post.findMany({
      select: {
        id: true,
        workspaceId: true,
        status: true,
        scheduledAt: true,
        publishedAt: true,
        createdAt: true,
        title: true,
        caption: true,
      },
      orderBy: [{ scheduledAt: "asc" }, { createdAt: "asc" }],
      take: 1000,
    }),
  ]);

  const accountByWorkspace = new Map<string, { platform: string; username: string; health: string; disconnected: boolean }[]>();
  for (const account of accounts) {
    const list = accountByWorkspace.get(account.workspaceId) ?? [];
    list.push({ platform: account.platform, username: account.username, health: account.health, disconnected: Boolean(account.disconnectedAt) });
    accountByWorkspace.set(account.workspaceId, list);
  }

  const counts = new Map<string, Record<string, number>>();
  for (const row of byBrandStatus) {
    const current = counts.get(row.workspaceId) ?? {};
    current[row.status] = row._count;
    counts.set(row.workspaceId, current);
  }

  const brands = workspaces.map((workspace) => {
    const statusCounts = counts.get(workspace.id) ?? {};
    const total = Object.values(statusCounts).reduce((sum, n) => sum + n, 0);
    return {
      id: workspace.id,
      name: workspace.name,
      slug: workspace.slug,
      timezone: workspace.timezone,
      accounts: accountByWorkspace.get(workspace.id) ?? [],
      posts: {
        total,
        draft: statusCounts.DRAFT ?? 0,
        scheduled: statusCounts.SCHEDULED ?? 0,
        publishing: statusCounts.PUBLISHING ?? 0,
        published: statusCounts.PUBLISHED ?? 0,
        failed: statusCounts.FAILED ?? 0,
        partial: statusCounts.PARTIAL ?? 0,
      },
    };
  });

  return NextResponse.json({
    ok: true,
    totals: Object.fromEntries(byStatus.map((row) => [row.status, row._count])),
    postCount: posts.length,
    brands,
    posts: posts.map((post) => ({
      id: post.id,
      workspaceId: post.workspaceId,
      status: post.status,
      scheduledAt: post.scheduledAt,
      publishedAt: post.publishedAt,
      createdAt: post.createdAt,
      title: post.title,
      captionPreview: (post.caption || "").slice(0, 80),
    })),
  });
});
