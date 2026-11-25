import Link from "next/link";

import { StatusPill } from "@/components/status-pill";
import { Button } from "@/components/ui/button";
import { requireUser, resolveWorkspace } from "@/lib/auth";
import { entitlementsFor } from "@/lib/entitlements";
import { formatStorage } from "@/lib/pricing";
import { prisma } from "@/lib/db";
import { formatInZone } from "@/lib/time";

export default async function DashboardPage() {
  const user = await requireUser();
  const { current } = await resolveWorkspace(user.id);
  if (!current) return null;
  const workspace = current.workspace;
  const entitlements = entitlementsFor(workspace.billingAccount);
  const [accounts, upcoming, failed, published] = await Promise.all([
    prisma.socialAccount.count({ where: { workspaceId: workspace.id, health: { not: "DISCONNECTED" } } }),
    prisma.post.findMany({
      where: { workspaceId: workspace.id, status: { in: ["SCHEDULED", "DRAFT"] } },
      orderBy: { scheduledAt: "asc" },
      take: 5,
      include: { targets: { include: { socialAccount: true } } },
    }),
    prisma.post.count({ where: { workspaceId: workspace.id, status: { in: ["FAILED", "PARTIAL"] } } }),
    prisma.post.count({ where: { workspaceId: workspace.id, status: "PUBLISHED" } }),
  ]);
  const videoBytes = Number(workspace.videoBytes);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{workspace.name}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {entitlements.planName}
            {entitlements.trial && entitlements.trialEndsAt ? ` · trial ends ${formatInZone(entitlements.trialEndsAt, workspace.timezone, { hour: undefined, minute: undefined })}` : ""}
            {!entitlements.active ? " · trial ended" : ""}
          </p>
        </div>
        <Button asChild>
          <Link href="/dashboard/compose">Compose</Link>
        </Button>
      </div>
      {!entitlements.active ? (
        <p className="rounded-xl bg-amber-500/10 px-4 py-3 text-sm">The trial has ended. Choose a plan to schedule again.</p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Connected accounts" value={`${accounts}/${entitlements.accountsPerWorkspace}`} />
        <Stat label="Posts this month" value={`${workspace.postsThisPeriod}/${entitlements.monthlyPosts}`} />
        <Stat label="Published" value={String(published)} />
        <Stat label="Needs attention" value={String(failed)} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl bg-card p-5 ring-1 ring-foreground/10">
          <p className="text-sm text-muted-foreground">Video storage</p>
          <p className="mt-2 text-sm">{formatStorage(videoBytes)} of {formatStorage(entitlements.videoStorageBytes)}</p>
          <div className="mt-3 h-2 rounded-full bg-muted">
            <div className="h-2 rounded-full bg-primary" style={{ width: `${Math.min(100, (videoBytes / entitlements.videoStorageBytes) * 100)}%` }} />
          </div>
        </div>
        <div className="rounded-2xl bg-card p-5 ring-1 ring-foreground/10">
          <p className="text-sm text-muted-foreground">Monthly posts</p>
          <div className="mt-3 h-2 rounded-full bg-muted">
            <div className="h-2 rounded-full bg-primary" style={{ width: `${Math.min(100, (workspace.postsThisPeriod / entitlements.monthlyPosts) * 100)}%` }} />
          </div>
        </div>
      </div>
      <section>
        <h2 className="text-lg font-semibold">Coming up</h2>
        {upcoming.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">No drafts or scheduled posts. Compose the first one.</p>
        ) : (
          <ul className="mt-3 divide-y divide-border rounded-2xl ring-1 ring-foreground/10">
            {upcoming.map((post) => (
              <li key={post.id}>
                <Link href={`/dashboard/posts/${post.id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-muted/40">
                  <span>
                    <span className="font-medium">{post.caption.slice(0, 80) || "Untitled draft"}</span>
                    <span className="mt-1 block text-muted-foreground">
                      {post.scheduledAt ? formatInZone(post.scheduledAt, post.timezone) : "No time yet"}
                    </span>
                  </span>
                  <StatusPill status={post.status} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-card p-5 ring-1 ring-foreground/10">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold tracking-tight">{value}</p>
    </div>
  );
}
