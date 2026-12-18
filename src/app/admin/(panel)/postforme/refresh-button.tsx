"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

export function RefreshButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => start(() => router.refresh())}
      className="rounded-lg border border-border bg-card px-3 py-1.5 text-sm font-medium shadow-card hover:bg-muted disabled:opacity-60"
    >
      {pending ? "Refreshing…" : "Refresh now"}
    </button>
  );
}
