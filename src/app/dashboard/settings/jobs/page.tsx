import Link from "next/link";

import { InlineError } from "@/components/inline-error";
import { JobsPanel, type ActivityRow, type JobRow } from "@/components/jobs-panel";
import { hasRole, requireUser, resolveWorkspace, userIsAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { jobCatalog } from "@/lib/jobs/orchestrator";
import { load } from "@/lib/load";

export const dynamic = "force-dynamic";

const TABS = ["all", "running", "failed", "dead"] as const;
type Tab = (typeof TABS)[number];

export default async function JobsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireUser();
  const { scope, all, memberships } = await resolveWorkspace(user.id);
  const params = await searchParams;
  const tab: Tab = (TABS as readonly string[]).includes(params.tab ?? "") ? (params.tab as Tab) : "all";
  const isAdmin = userIsAdmin(user);
  const workspaceIds = scope.map((member) => member.workspaceId);
  const brandNames = new Map(memberships.map((member) => [member.workspaceId, member.workspace.name]));
  const adminOf = new Set(memberships.filter((member) => hasRole(member.role, "ADMIN")).map((member) => member.workspaceId));
  const scopeWhere = { OR: [{ workspaceId: { in: workspaceIds } }, ...(isAdmin ? [{ workspaceId: null }] : [])] };
  const statusWhere =
    tab === "running"
      ? { status: { in: ["RUNNING", "QUEUED"] as ("RUNNING" | "QUEUED")[] } }
      : tab === "failed"
        ? { status: "FAILED" as const }
        : tab === "dead"
          ? { status: "DEAD" as const, dismissedAt: null }
          : {};

  const result = await load("jobs", async () => {
    const [runs, counts, notes, catalog] = await Promise.all([
      prisma.jobRun.findMany({ where: { ...scopeWhere, ...statusWhere }, orderBy: { createdAt: "desc" }, take: 100 }),
      prisma.jobRun.groupBy({ by: ["status"], where: { ...scopeWhere, dismissedAt: null }, _count: { _all: true } }),
      prisma.notification.findMany({
        where: { userId: user.id, OR: [{ workspaceId: { in: workspaceIds } }, { workspaceId: null }] },
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
      jobCatalog(),
    ]);
    const recentRuns = tab === "all" ? runs.slice(0, 15) : await prisma.jobRun.findMany({ where: scopeWhere, orderBy: { createdAt: "desc" }, take: 15 });
    return { runs, counts, notes, catalog, recentRuns };
  });

  if (!result.ok) {
    return (
      <div className="space-y-6">
        <Header />
        <InlineError title="Couldn't load background jobs" message={result.message} hint={result.hint} reference={result.reference} retryHref="/dashboard/settings/jobs" />
      </div>
    );
  }

  const { runs, counts, notes, catalog, recentRuns } = result.data;
  const count = (status: string) => counts.find((row) => row.status === status)?._count._all ?? 0;
  const canManage = (workspaceId: string | null) => (workspaceId ? adminOf.has(workspaceId) : isAdmin);

  const rows: JobRow[] = runs.map((run) => ({
    id: run.id,
    name: catalog.labels[run.name] ?? run.name,
    rawName: run.name,
    brand: run.workspaceId ? (brandNames.get(run.workspaceId) ?? "Brand") : "System",
    status: run.status,
    attempts: run.attempts,
    maxAttempts: run.maxAttempts,
    nextRunAt: run.nextRunAt?.toISOString() ?? null,
    lastError: run.lastError,
    durationMs: run.startedAt && run.finishedAt ? run.finishedAt.getTime() - run.startedAt.getTime() : null,
    createdAt: run.createdAt.toISOString(),
    dismissed: Boolean(run.dismissedAt),
    retryable: catalog.retryable.has(run.name) && canManage(run.workspaceId),
    canDismiss: run.status === "DEAD" && !run.dismissedAt && canManage(run.workspaceId),
  }));

  const activity: ActivityRow[] = [
    ...recentRuns.map((run) => ({
      id: `job:${run.id}`,
      at: (run.finishedAt ?? run.startedAt ?? run.createdAt).toISOString(),
      text: `${catalog.labels[run.name] ?? run.name} ${run.status === "SUCCEEDED" ? "finished" : run.status === "RUNNING" ? "is running" : run.status === "QUEUED" ? "is queued" : run.status === "FAILED" ? "failed, will retry" : "stopped after repeated failures"}`,
      brand: run.workspaceId ? (brandNames.get(run.workspaceId) ?? null) : "System",
      tone: run.status === "SUCCEEDED" ? ("success" as const) : run.status === "FAILED" || run.status === "DEAD" ? ("error" as const) : ("info" as const),
    })),
    ...notes.map((note) => ({
      id: `note:${note.id}`,
      at: note.createdAt.toISOString(),
      text: note.title,
      brand: note.workspaceId ? (brandNames.get(note.workspaceId) ?? null) : null,
      tone: note.severity === "error" ? ("error" as const) : note.severity === "success" ? ("success" as const) : note.severity === "warning" ? ("warning" as const) : ("info" as const),
      href: note.actionUrl ?? undefined,
    })),
  ]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 20);

  return (
    <div className="space-y-6">
      <Header scopeLabel={all ? "all brands" : (scope[0]?.workspace.name ?? "")} />
      <JobsPanel
        tab={tab}
        counts={{ all: counts.reduce((sum, row) => sum + row._count._all, 0), running: count("RUNNING") + count("QUEUED"), failed: count("FAILED"), dead: count("DEAD") }}
        rows={rows}
        activity={activity}
        canRun={workspaceIds.some((id) => adminOf.has(id))}
        demoSeed={process.env.SOZAL_DEMO_SEED === "1" && isAdmin}
      />
    </div>
  );
}

function Header({ scopeLabel }: { scopeLabel?: string }) {
  return (
    <div>
      <p className="text-sm text-muted-foreground">
        <Link href="/dashboard/settings" className="hover:underline">Settings</Link> / Jobs &amp; activity
      </p>
      <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.02em]">Jobs &amp; activity</h1>
      <p className="text-sm text-muted-foreground">
        Background work{scopeLabel ? ` for ${scopeLabel}` : ""}: scheduled publishing, result checks, stats syncs and connection checks. Failed jobs retry automatically with growing delays (30s up to 30 min) and stop after their last attempt.
      </p>
    </div>
  );
}
