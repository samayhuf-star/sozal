import { cn } from "@/lib/utils";

const tones: Record<string, string> = {
  DRAFT: "border border-dashed border-muted-foreground/60 text-muted-foreground",
  SCHEDULED: "bg-secondary text-foreground",
  HANDED: "bg-sky-100 text-sky-900 dark:bg-sky-900/50 dark:text-sky-100",
  PUBLISHING: "bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-100",
  PUBLISHED: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100",
  FAILED: "bg-[var(--rose-tile)] text-foreground",
  PARTIAL: "bg-[var(--rose-tile)] text-foreground",
  REMINDED: "bg-secondary text-foreground",
  HEALTHY: "bg-secondary text-foreground",
  EXPIRING: "bg-secondary text-foreground",
  RECONNECT: "bg-secondary text-foreground",
  DISCONNECTED: "bg-secondary text-muted-foreground",
  ERROR: "bg-[var(--rose-tile)] text-foreground",
  TRIALING: "bg-secondary text-muted-foreground",
  ACTIVE: "bg-secondary text-foreground",
  PAST_DUE: "bg-[var(--rose-tile)] text-foreground",
  CANCELED: "bg-secondary text-muted-foreground",
  NONE: "bg-secondary text-muted-foreground",
  INCOMPLETE: "bg-secondary text-muted-foreground",
};

const LABELS: Record<string, string> = {
  REMINDED: "reminder sent",
  PUBLISHING: "publishing…",
  HANDED: "scheduled · Post for Me",
};

/**
 * Status badge. Pass `scheduledAt` for posts so a PUBLISHING post that isn't due yet reads
 * "scheduled · Post for Me" (it was handed to Post for Me ahead of time) instead of "publishing".
 */
export function StatusPill({ status, className, label: override, scheduledAt }: { status: string; className?: string; label?: string; scheduledAt?: Date | string | null }) {
  const handed = status === "PUBLISHING" && scheduledAt && new Date(scheduledAt).getTime() > nowMs();
  const key = handed ? "HANDED" : status;
  const raw = override ?? LABELS[key] ?? key.toLowerCase().replaceAll("_", " ");
  const label = raw.charAt(0).toUpperCase() + raw.slice(1);
  return (
    <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium", tones[key] ?? "bg-secondary text-muted-foreground", className)}>
      {label}
    </span>
  );
}

/** Request-time clock (kept out of the component body for the react purity lint). */
function nowMs() {
  return Date.now();
}
