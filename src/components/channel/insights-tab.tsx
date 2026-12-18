import { Loader2, Sparkles } from "lucide-react";

import type { InsightsResult } from "@/components/channel/types";

const PRIORITY = {
  high: "border-danger-border bg-danger-soft text-danger-ink",
  medium: "border-primary/30 bg-primary/10 text-primary",
  low: "border-border bg-secondary text-ink-secondary",
} as const;

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <h3 className="mb-3 text-sm font-semibold text-foreground">{title}</h3>
      {children}
    </section>
  );
}

export function InsightsTab({
  selectedCount,
  loading,
  error,
  result,
  onGenerate,
  onClearSelection,
}: {
  selectedCount: number;
  loading: boolean;
  error: string | null;
  result: InsightsResult | null;
  onGenerate: () => void;
  onClearSelection: () => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4">
        <div className="min-w-0 flex-1 text-sm text-ink-secondary">
          {selectedCount > 0 ? (
            <>
              Analyzing <strong className="text-foreground">{selectedCount} selected video{selectedCount === 1 ? "" : "s"}</strong>.{" "}
              <button type="button" onClick={onClearSelection} className="font-medium text-primary hover:underline">Analyze the whole channel instead</button>
            </>
          ) : (
            "Analyzing the whole channel: top and bottom performers, and Shorts versus long-form."
          )}
        </div>
        <button type="button" onClick={onGenerate} disabled={loading} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-60">
          {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
          {loading ? "Analyzing…" : "Generate AI Insights"}
        </button>
      </div>
      {error ? <p role="alert" className="rounded-xl border border-danger-border bg-danger-soft p-3 text-sm text-danger-ink">{error}</p> : null}
      {!result && !loading && !error ? <p className="rounded-xl border border-border bg-card p-6 text-sm text-ink-secondary">Insights are only generated when you click the button.</p> : null}
      {result ? (
        <div className="space-y-4">
          <p className="rounded-xl border border-border bg-card p-4 text-sm leading-6 text-foreground">{result.summary}</p>
          {result.source === "fallback" ? <p className="text-xs text-muted-foreground">The AI was unavailable, so these insights come from the numbers alone.</p> : null}
          <div className="grid gap-4 md:grid-cols-2">
            <Card title="What's doing good">
              {result.doingGood.length === 0 ? <p className="text-sm text-ink-secondary">Nothing stands out yet.</p> : (
                <ul className="space-y-3">{result.doingGood.map((item, i) => (
                  <li key={i} className="text-sm"><p className="font-medium text-foreground">{item.title}</p><p className="text-ink-secondary">{item.reason}</p></li>
                ))}</ul>
              )}
            </Card>
            <Card title="What's doing bad">
              {result.doingBad.length === 0 ? <p className="text-sm text-ink-secondary">No clear weak spots.</p> : (
                <ul className="space-y-3">{result.doingBad.map((item, i) => (
                  <li key={i} className="text-sm"><p className="font-medium text-foreground">{item.title}</p><p className="text-ink-secondary">{item.reason}</p></li>
                ))}</ul>
              )}
            </Card>
          </div>
          <Card title="Actionable next steps">
            <ul className="space-y-3">{result.nextSteps.map((step, i) => (
              <li key={i} className="flex items-start gap-3 text-sm">
                <span className={`mt-0.5 shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium capitalize ${PRIORITY[step.priority]}`}>{step.priority}</span>
                <div><p className="font-medium text-foreground">{step.action}</p><p className="text-ink-secondary">{step.impact}</p></div>
              </li>
            ))}</ul>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
