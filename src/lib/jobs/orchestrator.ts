import "server-only";

import type { JobRun, Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { notifyAdmins, notifyWorkspace } from "@/lib/notifications";

/**
 * Small DB-backed job orchestrator on top of the existing worker (no new infra).
 *
 * - runTracked() records one execution of background work in JobRun.
 * - A failure is retried with exponential backoff (30s base, 30m cap) until maxAttempts,
 *   then the run is dead-lettered (DEAD), brand members/admins are notified and an alert shows.
 * - Retries are executed by the sweeper (every minute from the pg-boss schedule in worker.ts),
 *   using handlers registered by name in src/lib/jobs/handlers.ts.
 * - Statuses: QUEUED (waiting to run), RUNNING, SUCCEEDED, FAILED (failed, retry at nextRunAt), DEAD.
 */

export type JobContext = { payload: Record<string, unknown>; workspaceId: string | null; attempt: number };
export type JobHandler = (context: JobContext) => Promise<unknown>;

type Registered = { handler: JobHandler; kind: string; label: string; maxAttempts: number };

const globalRegistry = globalThis as unknown as { sozalJobRegistry?: Map<string, Registered>; sozalHandlersLoaded?: Promise<void> };
const registry = (globalRegistry.sozalJobRegistry ??= new Map<string, Registered>());

export const BACKOFF_BASE_MS = 30_000;
export const BACKOFF_CAP_MS = 30 * 60_000;
const STALE_RUNNING_MS = 30 * 60_000;
const SUCCEEDED_RETENTION_MS = 14 * 24 * 60 * 60_000;

export function backoffMs(attempt: number) {
  return Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, attempt - 1));
}

export function registerJob(name: string, handler: JobHandler, options?: { kind?: string; label?: string; maxAttempts?: number }) {
  registry.set(name, { handler, kind: options?.kind ?? "system", label: options?.label ?? name, maxAttempts: options?.maxAttempts ?? 4 });
}

async function ensureHandlers() {
  globalRegistry.sozalHandlersLoaded ??= import("@/lib/jobs/handlers").then((module) => module.registerAllJobs());
  await globalRegistry.sozalHandlersLoaded;
}

export async function jobLabel(name: string) {
  await ensureHandlers();
  return registry.get(name)?.label ?? name;
}

/** Labels and retryability of every registered job, plus labels for record-only jobs. */
export async function jobCatalog() {
  await ensureHandlers();
  const labels: Record<string, string> = { "autopilot-batch": "Content Autopilot batch", "creative-render": "Post creative render" };
  for (const [name, entry] of registry) labels[name] = entry.label;
  return { labels, retryable: new Set(registry.keys()) };
}

export async function isRetryable(name: string) {
  await ensureHandlers();
  return registry.has(name);
}

function errorText(error: unknown) {
  const text = error instanceof Error ? error.message : typeof error === "string" ? error : "Unknown error";
  return text.slice(0, 1000);
}

function json(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  try {
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  } catch {
    return undefined;
  }
}

async function deadLetter(run: Pick<JobRun, "id" | "name" | "workspaceId">, message: string) {
  const label = await jobLabel(run.name);
  const notice = {
    kind: "JOB_FAILED" as const,
    severity: "error" as const,
    title: `${label} failed and stopped retrying`,
    body: message.slice(0, 300),
    actionUrl: "/dashboard/settings/jobs?tab=dead",
    actionLabel: "View jobs",
    dedupeKey: `job-dead:${run.name}:${run.workspaceId ?? "system"}`,
  };
  if (run.workspaceId) await notifyWorkspace(run.workspaceId, notice);
  else await notifyAdmins(notice);
}

/** Record a failed attempt: schedule a retry with backoff, or dead-letter after maxAttempts. */
async function recordFailure(run: Pick<JobRun, "id" | "name" | "workspaceId">, attempts: number, maxAttempts: number, error: unknown) {
  const message = errorText(error);
  const now = new Date();
  if (attempts >= maxAttempts) {
    await prisma.jobRun.update({
      where: { id: run.id },
      data: { status: "DEAD", lastError: message, finishedAt: now, deadLetteredAt: now, nextRunAt: null, attempts },
    });
    await deadLetter(run, message);
    return "DEAD" as const;
  }
  await prisma.jobRun.update({
    where: { id: run.id },
    data: { status: "FAILED", lastError: message, finishedAt: now, nextRunAt: new Date(now.getTime() + backoffMs(attempts)), attempts },
  });
  return "FAILED" as const;
}

export interface RunTrackedOptions<T> {
  name: string;
  kind?: string;
  workspaceId?: string | null;
  payload?: Record<string, unknown>;
  maxAttempts?: number;
  handler: () => Promise<T>;
  /**
   * Return true when the run did nothing worth recording (e.g. a sweep that found no due posts).
   * Such runs leave no JobRun row; failures are always recorded.
   */
  isNoop?: (result: T) => boolean;
  /** Re-throw after recording (when the caller has its own retry, e.g. pg-boss). */
  rethrow?: boolean;
}

/**
 * Run background work and record it. When the same job (name + brand) already has a retry
 * pending, a new failure doesn't add another row, so a sweep failing every few seconds
 * produces one retrying run, not thousands.
 */
export async function runTracked<T>(options: RunTrackedOptions<T>): Promise<T | undefined> {
  const startedAt = new Date();
  const maxAttempts = options.maxAttempts ?? 4;
  const workspaceId = options.workspaceId ?? null;
  const base = {
    name: options.name,
    kind: options.kind ?? "system",
    workspaceId,
    maxAttempts,
    payload: json(options.payload),
    startedAt,
  };
  // Without isNoop every run is recorded, so create the row up front (visible as RUNNING).
  const upfront = options.isNoop ? null : await prisma.jobRun.create({ data: { ...base, status: "RUNNING", attempts: 1 } }).catch(() => null);
  try {
    const result = await options.handler();
    const finishedAt = new Date();
    if (upfront) {
      await prisma.jobRun.update({ where: { id: upfront.id }, data: { status: "SUCCEEDED", finishedAt, result: json(result), lastError: null } }).catch(() => undefined);
    } else if (!options.isNoop?.(result)) {
      await prisma.jobRun.create({ data: { ...base, status: "SUCCEEDED", attempts: 1, finishedAt, result: json(result) } }).catch(() => undefined);
    }
    return result;
  } catch (error) {
    try {
      const pending = await prisma.jobRun.findFirst({
        where: { name: options.name, workspaceId, status: { in: ["FAILED", "QUEUED"] }, id: upfront ? { not: upfront.id } : undefined },
        select: { id: true },
      });
      if (pending) {
        if (upfront) await prisma.jobRun.delete({ where: { id: upfront.id } }).catch(() => undefined);
        await prisma.jobRun.update({ where: { id: pending.id }, data: { lastError: errorText(error) } });
      } else {
        const row = upfront ?? (await prisma.jobRun.create({ data: { ...base, status: "RUNNING", attempts: 1 } }));
        await recordFailure(row, 1, maxAttempts, error);
      }
    } catch (recordError) {
      console.error("[sozal] could not record job failure", options.name, errorText(recordError));
    }
    console.error(`[sozal] job ${options.name} failed`, errorText(error));
    if (options.rethrow) throw error;
    return undefined;
  }
}

/** Queue a registered job to run on the next sweep (used by "Run now" buttons). */
export async function enqueueJob(name: string, options?: { workspaceId?: string | null; payload?: Record<string, unknown>; kind?: string }) {
  await ensureHandlers();
  const entry = registry.get(name);
  if (!entry) throw new Error(`No job named ${name}.`);
  return prisma.jobRun.create({
    data: {
      name,
      kind: options?.kind ?? entry.kind,
      workspaceId: options?.workspaceId ?? null,
      payload: json(options?.payload ?? {}),
      maxAttempts: entry.maxAttempts,
      status: "QUEUED",
      nextRunAt: new Date(),
    },
  });
}

/** Claim and execute one QUEUED/FAILED run. Returns the final status, or null when someone else claimed it. */
export async function executeJobRun(id: string) {
  await ensureHandlers();
  const run = await prisma.jobRun.findUnique({ where: { id } });
  if (!run) return null;
  const entry = registry.get(run.name);
  const claimed = await prisma.jobRun.updateMany({
    where: { id, status: { in: ["QUEUED", "FAILED"] } },
    data: { status: "RUNNING", startedAt: new Date(), attempts: { increment: 1 }, nextRunAt: null },
  });
  if (claimed.count === 0) return null;
  const attempts = run.attempts + 1;
  if (!entry) {
    return recordFailure(run, run.maxAttempts, run.maxAttempts, new Error(`No handler is registered for "${run.name}", so it can't be retried automatically.`));
  }
  try {
    const payload = run.payload && typeof run.payload === "object" && !Array.isArray(run.payload) ? (run.payload as Record<string, unknown>) : {};
    const result = await entry.handler({ payload, workspaceId: run.workspaceId, attempt: attempts });
    await prisma.jobRun.update({ where: { id }, data: { status: "SUCCEEDED", finishedAt: new Date(), result: json(result), lastError: null } });
    return "SUCCEEDED" as const;
  } catch (error) {
    console.error(`[sozal] job ${run.name} retry failed`, errorText(error));
    return recordFailure(run, attempts, run.maxAttempts, error);
  }
}

/**
 * Every minute: recover runs stuck in RUNNING (process restarted mid-run), execute due
 * QUEUED/FAILED runs, and purge SUCCEEDED runs older than 14 days.
 */
export async function sweepJobRuns() {
  const now = new Date();
  await prisma.jobRun.updateMany({
    where: { status: "RUNNING", startedAt: { lt: new Date(now.getTime() - STALE_RUNNING_MS) } },
    data: { status: "FAILED", lastError: "The run was interrupted (server restart?). Retrying.", nextRunAt: now },
  });
  const due = await prisma.jobRun.findMany({
    where: { status: { in: ["QUEUED", "FAILED"] }, nextRunAt: { lte: now } },
    orderBy: { nextRunAt: "asc" },
    take: 10,
    select: { id: true },
  });
  let ran = 0;
  for (const row of due) {
    const status = await executeJobRun(row.id).catch((error) => {
      console.error("[sozal] job sweep execute", errorText(error));
      return null;
    });
    if (status) ran += 1;
  }
  const purged = await prisma.jobRun.deleteMany({ where: { status: "SUCCEEDED", createdAt: { lt: new Date(now.getTime() - SUCCEEDED_RETENTION_MS) } } });
  return { ran, purged: purged.count };
}

/** Manual retry from the Jobs page: re-queue a FAILED or DEAD run now, with a fresh attempt budget when dead. */
export async function retryJobRun(id: string) {
  await ensureHandlers();
  const run = await prisma.jobRun.findUnique({ where: { id } });
  if (!run) return { ok: false as const, error: { code: "NOT_FOUND", message: "That job no longer exists.", hint: "Refresh the page." } };
  if (!registry.has(run.name)) {
    return { ok: false as const, error: { code: "VALIDATION", message: "This job can't be retried from here.", hint: "Start it again from the page that created it." } };
  }
  if (run.status === "RUNNING") return { ok: false as const, error: { code: "VALIDATION", message: "This job is running right now.", hint: "Wait for it to finish." } };
  await prisma.jobRun.update({
    where: { id },
    data: {
      status: "QUEUED",
      nextRunAt: new Date(),
      deadLetteredAt: null,
      dismissedAt: null,
      ...(run.status === "DEAD" || run.status === "SUCCEEDED" ? { attempts: 0 } : {}),
    },
  });
  const status = await executeJobRun(id);
  return { ok: true as const, status };
}

export async function dismissJobRun(id: string) {
  await prisma.jobRun.update({ where: { id }, data: { dismissedAt: new Date() } });
}
