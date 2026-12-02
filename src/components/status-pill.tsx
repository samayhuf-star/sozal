import { cn } from "@/lib/utils";

const tones: Record<string, string> = {
  DRAFT: "bg-secondary text-muted-foreground",
  SCHEDULED: "bg-secondary text-muted-foreground",
  PUBLISHING: "bg-secondary text-foreground",
  PUBLISHED: "bg-secondary text-foreground",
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
};

export function StatusPill({ status, className }: { status: string; className?: string }) {
  const label = LABELS[status] ?? status.toLowerCase().replaceAll("_", " ");
  return (
    <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium capitalize", tones[status] ?? tones.DRAFT, className)}>
      {label}
    </span>
  );
}
