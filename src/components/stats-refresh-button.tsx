"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { refreshStatsAction } from "@/actions/stats";
import { Button } from "@/components/ui/button";
import { runAction } from "@/lib/action-toast";

/**
 * Last-resort limit in the browser. The server action itself gives up after at most 4 minutes
 * (see refreshStatsAction); this also covers a lost connection or a response that never arrives,
 * so the "Checking connections and reading accounts…" banner always clears.
 */
const CLIENT_TIMEOUT_MS = 270_000;

class ClientTimeout extends Error {}

function withClientTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ClientTimeout("Sync timed out")), ms);
  });
  promise.catch(() => undefined);
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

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
          await runAction(
            withClientTimeout(refreshStatsAction(), CLIENT_TIMEOUT_MS).catch((error: unknown) => {
              if (error instanceof ClientTimeout) {
                return {
                  ok: false as const,
                  error: {
                    message: "Sync is taking too long and was stopped waiting.",
                    hint: "The sync may still finish in the background. Reload this page in a minute to see the latest stats.",
                  },
                };
              }
              throw error;
            }),
            {
              loading: "Checking connections and reading accounts…",
              success: (result) => (result && "message" in result ? result.message : "Stats refreshed."),
            },
          );
          // Show whatever was read, even after a timeout.
          router.refresh();
        })
      }
    >
      <RefreshCw className={`size-4 ${pending ? "animate-spin" : ""}`} />
      {pending ? "Reading accounts…" : label}
    </Button>
  );
}
