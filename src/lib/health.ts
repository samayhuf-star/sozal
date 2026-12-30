export type HealthInput = {
  databaseOk: boolean;
  /** Scheduled posts whose time passed more than the grace period ago and that nobody has picked up. */
  overduePosts: number | null;
};

export type HealthReport = {
  ok: boolean;
  checks: { database: "ok" | "down"; overduePosts: { status: "ok" | "late" | "unknown"; count: number | null } };
};

/** The database must answer, and no scheduled post may be waiting past its time. */
export function evaluateHealth(input: HealthInput): HealthReport {
  const database = input.databaseOk ? "ok" : "down";
  const late = input.overduePosts !== null && input.overduePosts > 0;
  const overdue = { status: input.overduePosts === null ? ("unknown" as const) : late ? ("late" as const) : ("ok" as const), count: input.overduePosts };
  return { ok: input.databaseOk && !late, checks: { database, overduePosts: overdue } };
}

/** A post is overdue when it should have gone out this long ago. The sweep runs every minute. */
export const OVERDUE_GRACE_MS = 10 * 60_000;
