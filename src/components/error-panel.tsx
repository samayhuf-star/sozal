"use client";

import Link from "next/link";
import { useEffect } from "react";
import { AlertTriangle, RotateCw } from "lucide-react";

function details(error: unknown) {
  const digest = error && typeof error === "object" && "digest" in error && typeof (error as { digest?: unknown }).digest === "string" ? (error as { digest: string }).digest : null;
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : null;
  return { digest, message };
}

/** Friendly error fallback shared by app/error.tsx and app/dashboard/error.tsx. */
export function ErrorPanel({ error, retry, title = "Something went wrong" }: { error: unknown; retry: () => void; title?: string }) {
  const { digest, message } = details(error);
  useEffect(() => {
    console.error("[sozal] page error", digest ?? "", error);
  }, [error, digest]);

  return (
    <div role="alert" className="mx-auto my-10 max-w-lg rounded-xl border border-border bg-card shadow-card px-6 py-10 text-center">
      <span className="mx-auto mb-4 grid size-11 place-items-center rounded-xl border border-danger-border bg-danger-soft text-destructive">
        <AlertTriangle className="size-5" strokeWidth={1.75} />
      </span>
      <h1 className="text-[24px] font-semibold tracking-[-0.02em]">{title}</h1>
      <p className="mx-auto mt-2 max-w-sm text-sm text-muted-foreground">
        This page couldn&apos;t load. It&apos;s usually temporary, so try again. Your posts and schedules are safe.
      </p>
      {process.env.NODE_ENV !== "production" && message ? (
        <p className="mx-auto mt-3 max-w-sm break-words rounded-lg border border-divider bg-muted px-3 py-2 text-left font-mono text-[12px] text-muted-foreground">{message}</p>
      ) : null}
      {digest ? <p className="mt-3 text-[12px] text-muted-foreground">Reference: {digest}</p> : null}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        <button type="button" onClick={() => retry()} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-hover">
          <RotateCw className="size-4" /> Try again
        </button>
        <Link href="/dashboard" className="inline-flex h-10 items-center rounded-full border border-border bg-card px-5 text-sm font-medium hover:border-border-strong">
          Go to Queue
        </Link>
      </div>
    </div>
  );
}
