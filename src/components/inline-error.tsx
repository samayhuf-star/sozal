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
    <div role="alert" className={cn("flex items-start gap-3 rounded-lg border border-danger-border bg-danger-soft px-4 py-3.5 text-sm text-danger-ink", className)}>
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" strokeWidth={1.75} />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{title}</p>
        {message ? <p className="mt-0.5 break-words opacity-90">{message}</p> : null}
        {hint ? <p className="mt-0.5 break-words opacity-90">{hint}</p> : null}
        {reference ? <p className="mt-1 text-[12px] opacity-75">Reference: {reference}</p> : null}
      </div>
      {retryHref ? (
        <Link href={retryHref} className="shrink-0 rounded-md border border-danger-border bg-card px-3 py-1 text-[13px] font-medium text-danger-ink hover:bg-danger-soft">
          Retry
        </Link>
      ) : null}
    </div>
  );
}
