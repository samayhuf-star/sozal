/** Distinct explanations for a missing "views" number (pure, unit tested). */

export type ViewsLabelKind = "value" | "no_posts" | "not_shared" | "sync_failed" | "not_synced";

export const VIEWS_LABEL_TEXT: Record<Exclude<ViewsLabelKind, "value">, string> = {
  no_posts: "No posts in this window",
  not_shared: "Platform doesn't share views",
  sync_failed: "Sync failed",
  not_synced: "Not synced yet",
};

export function viewsLabelKind(input: {
  views: number | null;
  hasReading: boolean;
  readFailed: boolean;
  postsInWindow: number;
  /** True when numbers are gains between two readings, which can be empty even with no new posts. */
  gainedBasis?: boolean;
}): ViewsLabelKind {
  if (input.views !== null) return "value";
  if (!input.hasReading) return input.readFailed ? "sync_failed" : "not_synced";
  if (input.postsInWindow === 0 && !input.gainedBasis) return "no_posts";
  return "not_shared";
}

const PRIORITY: ViewsLabelKind[] = ["not_shared", "sync_failed", "not_synced", "no_posts"];

/** One label for a total made of several accounts that all had no number. */
export function aggregateViewsLabel(kinds: ViewsLabelKind[]): Exclude<ViewsLabelKind, "value"> | null {
  for (const kind of PRIORITY) if (kinds.includes(kind)) return kind as Exclude<ViewsLabelKind, "value">;
  return null;
}

/** A published target's own views cell on the History page. */
export function targetViewsLabelKind(input: { views: number | null | undefined; metricsSyncedAt: Date | null | undefined }): ViewsLabelKind {
  if (input.views != null) return "value";
  return input.metricsSyncedAt ? "not_shared" : "not_synced";
}
