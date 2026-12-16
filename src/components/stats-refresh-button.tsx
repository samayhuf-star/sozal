"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { refreshStatsAction } from "@/actions/stats";
import { Button } from "@/components/ui/button";
import { runAction } from "@/lib/action-toast";

export function StatsRefreshButton({ label = "Refresh now", variant = "outline" }: { label?: string; variant?: "outline" | "default" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant={variant}
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await runAction(refreshStatsAction(), {
            loading: "Checking connections and reading accounts…",
            success: (result) => (result && "message" in result ? result.message : "Stats refreshed."),
          });
          router.refresh();
        })
      }
    >
      <RefreshCw className={`size-4 ${pending ? "animate-spin" : ""}`} />
      {pending ? "Reading accounts…" : label}
    </Button>
  );
}
