import { cn } from "@/lib/utils";

const tones: Record<string, string> = {
  DRAFT: "bg-muted text-muted-foreground",
  SCHEDULED: "bg-sky-500/15 text-sky-800 dark:text-sky-200",
  PUBLISHING: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
  PUBLISHED: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
  FAILED: "bg-rose-500/15 text-rose-800 dark:text-rose-200",
  PARTIAL: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
  HEALTHY: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
  EXPIRING: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
  RECONNECT: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
  DISCONNECTED: "bg-muted text-muted-foreground",
  ERROR: "bg-rose-500/15 text-rose-800 dark:text-rose-200",
  TRIALING: "bg-sky-500/15 text-sky-800 dark:text-sky-200",
  ACTIVE: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
  PAST_DUE: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
  CANCELED: "bg-muted text-muted-foreground",
  NONE: "bg-muted text-muted-foreground",
  INCOMPLETE: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
};

export function StatusPill({ status, className }: { status: string; className?: string }) {
  const label = status.toLowerCase().replaceAll("_", " ");
  return (
    <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium capitalize", tones[status] ?? tones.DRAFT, className)}>
      {label}
    </span>
  );
}
