"use client";

import { useState, useTransition } from "react";

import { syncAnalyticsAction } from "@/actions/admin";
import { Button } from "@/components/ui/button";

export function AdminSyncButton() {
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-3">
      <Button
        type="button"
        variant="outline"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await syncAnalyticsAction();
            setMessage(result.ok ? result.message : result.error);
          })
        }
      >
        {pending ? "Syncing…" : "Sync from networks"}
      </Button>
      {message ? <span className="text-xs text-muted-foreground">{message}</span> : null}
    </div>
  );
}
