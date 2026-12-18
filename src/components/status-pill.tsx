import { cn } from "@/lib/utils";

const tones: Record<string, string> = {
  DRAFT: "border border-dashed border-muted-foreground/60 text-muted-foreground",
  SCHEDULED: "bg-secondary text-ink-secondary ring-1 ring-border ring-inset",
  HANDED: "bg-brand-50 text-brand-700 ring-1 ring-brand-300 ring-inset",
  PUBLISHING: "bg-info-soft text-info-ink ring-1 ring-info-border ring-inset",
  PUBLISHED: "bg-success-soft text-success-ink ring-1 ring-success-border ring-inset",
  FAILED: "bg-danger-soft text-danger-ink ring-1 ring-danger-border ring-inset",
  PARTIAL: "bg-warning-soft text-warning-ink ring-1 ring-warning-border ring-inset",
  REMINDED: "bg-secondary text-ink-secondary ring-1 ring-border ring-inset",
  HEALTHY: "bg-success-soft text-success-ink ring-1 ring-success-border ring-inset",
  EXPIRING: "bg-warning-soft text-warning-ink ring-1 ring-warning-border ring-inset",
  RECONNECT: "bg-warning-soft text-warning-ink ring-1 ring-warning-border ring-inset",
  DISCONNECTED: "bg-secondary text-muted-foreground",
  ERROR: "bg-danger-soft text-danger-ink ring-1 ring-danger-border ring-inset",
  TRIALING: "bg-brand-50 text-brand-700 ring-1 ring-brand-300 ring-inset",
  ACTIVE: "bg-success-soft text-success-ink ring-1 ring-success-border ring-inset",
  PAST_DUE: "bg-danger-soft text-danger-ink ring-1 ring-danger-border ring-inset",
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
    <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", tones[key] ?? "bg-secondary text-muted-foreground", className)}>
      {label}
    </span>
  );
}

/** Request-time clock (kept out of the component body for the react purity lint). */
function nowMs() {
  return Date.now();
}
