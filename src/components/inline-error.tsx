import Link from "next/link";
import { AlertTriangle } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Inline "Couldn't load X" panel used instead of crashing a page.
 * Retry is a plain link back to the current page (works in server components).
 */
export function InlineError({
  title,
  message,
  hint,
  retryHref,
  reference,
  className,
}: {
  title: string;
  message?: string | null;
  hint?: string | null;
  retryHref?: string;
  reference?: string | null;
  className?: string;
}) {
  return (
    <div role="alert" className={cn("flex items-start gap-3 rounded-2xl bg-[var(--rose-tile)] px-4 py-3.5 text-sm", className)}>
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" strokeWidth={1.75} />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{title}</p>
        {message ? <p className="mt-0.5 text-muted-foreground">{message}</p> : null}
        {hint ? <p className="mt-0.5 text-muted-foreground">{hint}</p> : null}
        {reference ? <p className="mt-1 text-[12px] text-muted-foreground">Reference: {reference}</p> : null}
      </div>
      {retryHref ? (
        <Link href={retryHref} className="shrink-0 rounded-full bg-background px-3 py-1 text-[13px] font-medium shadow-[0_0_0_1px_var(--border)]">
          Retry
        </Link>
      ) : null}
    </div>
  );
}
