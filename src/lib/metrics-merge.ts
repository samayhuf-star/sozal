export type ReportedMetrics = {
  likes?: number | null;
  comments?: number | null;
  views?: number | null;
  shares?: number | null;
};

/**
 * The numbers a network really reported, ready to save on a post target.
 * A number that is missing is left out, so the value already stored stays.
 * When nothing was reported, nothing is written and the sync time does not move.
 */
export function knownMetricsUpdate(metrics: ReportedMetrics | null | undefined, now: Date = new Date()) {
  if (!metrics) return {};
  const known: { likes?: number; comments?: number; views?: number; shares?: number } = {};
  for (const key of ["likes", "comments", "views", "shares"] as const) {
    const value = metrics[key];
    if (typeof value === "number" && Number.isFinite(value)) known[key] = value;
  }
  if (Object.keys(known).length === 0) return {};
  return { ...known, metricsSyncedAt: now };
}
