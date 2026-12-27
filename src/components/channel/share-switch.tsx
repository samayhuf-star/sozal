"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

/** Share every new long video of this channel as a link post on the brand's other accounts. */
export function ShareSwitch({ channelKey }: { channelKey: string }) {
  const [state, setState] = useState<{ on: boolean; brand: string; canManage: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/api/channel/share?channel=${encodeURIComponent(channelKey)}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((json) => { if (live) setState(json); }, () => undefined);
    return () => { live = false; };
  }, [channelKey]);

  if (!state) return null;

  async function change(on: boolean) {
    setBusy(true);
    try {
      const response = await fetch("/api/channel/share", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ channel: channelKey, on }) });
      const json = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (!response.ok) throw new Error(json?.error?.message ?? "Could not save. Try again.");
      setState((current) => (current ? { ...current, on } : current));
      toast.success(on ? "New long videos will be shared" : "Sharing is off");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <label className="flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-sm">
      <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={state.on} disabled={busy || !state.canManage} onChange={(event) => void change(event.target.checked)} />
      <span>
        <span className="font-medium text-foreground">Share new long videos on {state.brand}&apos;s other accounts</span>
        <span className="mt-0.5 block text-ink-secondary">When a long video goes live, Sozal posts its link and thumbnail to Facebook, X, LinkedIn, Pinterest and Threads. The first 3 wait for your approval in the Queue. Shorts and Instagram are left out.</span>
      </span>
    </label>
  );
}
