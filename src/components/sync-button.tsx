"use client";

import { useTransition } from "react";
import { RefreshCw } from "lucide-react";

import { syncHistory } from "@/actions/history";
import { Button } from "@/components/ui/button";
import { runAction } from "@/lib/action-toast";

export function SyncButton() {
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await runAction(syncHistory(), {
            loading: "Checking the networks…",
            success: (result) => (result?.updated ? `Updated stats for ${result.updated} post${result.updated === 1 ? "" : "s"}.` : "Checked the networks. Nothing new to update."),
            error: "Sync failed",
          });
        })
      }
    >
      <RefreshCw className={`mr-2 size-4 ${pending ? "animate-spin" : ""}`} />
      {pending ? "Syncing…" : "Sync results and stats"}
    </Button>
  );
}
