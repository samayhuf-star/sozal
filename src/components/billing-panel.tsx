"use client";

import { useState } from "react";

import { openBillingPortal, startCheckout } from "@/actions/billing";
import { cueMascot } from "@/lib/mascot";
import { Button } from "@/components/ui/button";
import { PLAN_LIST, formatMoney, type CurrencyCode, type IntervalId, type PlanId } from "@/lib/pricing";

export function BillingPanel({
  canBill,
  stripeReady,
  planName,
  status,
  notice,
}: {
  canBill: boolean;
  stripeReady: boolean;
  planName: string;
  status: string;
  notice?: string;
}) {
  const [currency, setCurrency] = useState<CurrencyCode>("usd");
  const [interval, setInterval] = useState<IntervalId>("month");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<PlanId | null>(null);

  async function checkout(planId: PlanId) {
    setPending(planId);
    setError(null);
    const result = await startCheckout(planId, currency, interval);
    if (result && !result.ok) {
      setError(result.error);
      setPending(null);
    }
  }

  return (
    <div className="min-w-0 space-y-6">
      <div>
        <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Billing</h1>
        <p className="mt-1 text-sm text-muted-foreground">Current plan: {planName} · {status.toLowerCase().replaceAll("_", " ")}. The subscription belongs to the brand owner and covers every workspace that plan includes.</p>
      </div>
      {notice ? <p className="rounded-xl bg-muted px-4 py-3 text-sm">{notice}</p> : null}
      {!stripeReady ? (
        <p className="rounded-2xl bg-secondary px-4 py-3 text-sm text-muted-foreground">Card checkout is not open on this workspace yet. The prices below are the real plan prices.</p>
      ) : null}
      <div className="flex max-w-full flex-wrap gap-2 text-sm">
        <span className="inline-flex rounded-full bg-secondary p-1">
          <button type="button" className={`rounded-full px-3 py-1.5 ${currency === "usd" ? "bg-card font-medium text-foreground shadow-[0_1px_2px_rgba(10,37,64,0.08)]" : "text-muted-foreground hover:text-foreground"}`} onClick={() => setCurrency("usd")}>USD</button>
          <button type="button" className={`rounded-full px-3 py-1.5 ${currency === "inr" ? "bg-card font-medium text-foreground shadow-[0_1px_2px_rgba(10,37,64,0.08)]" : "text-muted-foreground hover:text-foreground"}`} onClick={() => setCurrency("inr")}>INR</button>
        </span>
        <span className="inline-flex rounded-full bg-secondary p-1">
          <button type="button" className={`rounded-full px-3 py-1.5 ${interval === "month" ? "bg-card font-medium text-foreground shadow-[0_1px_2px_rgba(10,37,64,0.08)]" : "text-muted-foreground hover:text-foreground"}`} onClick={() => setInterval("month")}>Monthly</button>
          <button type="button" className={`rounded-full px-3 py-1.5 ${interval === "year" ? "bg-card font-medium text-foreground shadow-[0_1px_2px_rgba(10,37,64,0.08)]" : "text-muted-foreground hover:text-foreground"}`} onClick={() => setInterval("year")}>Yearly</button>
        </span>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {PLAN_LIST.map((plan) => {
          const price = plan.prices[currency][interval];
          return (
            <article key={plan.id} onMouseEnter={() => cueMascot("excited", 1600)} className={`relative overflow-hidden rounded-xl border p-6 ${plan.highlight ? "border-[#0A2540] bg-[#0A2540] text-white shadow-float" : "border-border bg-card shadow-card"}`}>
              {plan.highlight ? <span aria-hidden="true" className="bg-accent-bar absolute inset-x-0 top-0 h-1" /> : null}
              <h2 className="text-lg font-semibold">{plan.name}</h2>
              <p className="mt-2 text-3xl font-semibold tracking-[-0.02em] break-words tabular-nums">{formatMoney(price.amountCents, currency)}<span className={`text-sm font-normal ${plan.highlight ? "text-white/70" : "text-muted-foreground"}`}>/{interval === "year" ? "yr" : "mo"}</span></p>
              <p className={`mt-2 text-sm ${plan.highlight ? "text-white/70" : "text-muted-foreground"}`}>{plan.workspaces} workspaces · {plan.accountsPerWorkspace} accounts · {plan.monthlyPosts} posts/mo</p>
              {canBill ? (
                <Button className="mt-4" variant={plan.highlight ? "default" : "outline"} disabled={pending !== null} onClick={() => checkout(plan.id)}>
                  {pending === plan.id ? "Opening Checkout…" : "Choose"}
                </Button>
              ) : null}
            </article>
          );
        })}
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {canBill && stripeReady ? (
        <form action={async () => {
          const result = await openBillingPortal();
          if (result && !result.ok) setError(result.error);
        }}>
          <Button type="submit" variant="outline">Manage billing</Button>
        </form>
      ) : null}
    </div>
  );
}
