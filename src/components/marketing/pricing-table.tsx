"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { cueMascot } from "@/lib/mascot";
import { PLAN_LIST, type CurrencyCode } from "@/lib/pricing";

export function PricingTable() {
  const [currency, setCurrency] = useState<CurrencyCode>("usd");

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">Pay for the year and get two months free.</p>
        <div className="flex rounded-full bg-muted p-1 text-sm">
          <ToggleButton active={currency === "usd"} onClick={() => setCurrency("usd")}>USD</ToggleButton>
          <ToggleButton active={currency === "inr"} onClick={() => setCurrency("inr")}>INR</ToggleButton>
        </div>
      </div>
      <div className="mt-8 grid gap-4 lg:grid-cols-3">
        {PLAN_LIST.map((plan) => {
          const price = plan.prices[currency].month;
          return (
            <article
              key={plan.id}
              onMouseEnter={() => cueMascot("excited", 1800)}
              className={`lift flex flex-col rounded-2xl bg-card p-6 ring-1 ring-foreground/10 ${plan.highlight ? "ring-2 ring-primary" : ""}`}
            >
              <h3 className="text-lg font-semibold">{plan.name}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{plan.description}</p>
              <p className="mt-6 text-4xl font-semibold tracking-tight">
                {plan.id === "enterprise" ? <span className="mr-1 text-base font-medium text-muted-foreground">From</span> : null}
                {price.label}
                <span className="text-base font-normal text-muted-foreground">/mo</span>
              </p>
              <ul className="mt-6 space-y-2 text-sm text-muted-foreground">
                <li>{plan.workspaces} workspace{plan.workspaces === 1 ? "" : "s"}</li>
                <li>{plan.accountsPerWorkspace} accounts each</li>
                <li>{plan.monthlyPosts.toLocaleString()} posts a month</li>
              </ul>
              <Button asChild className="mt-8" variant={plan.highlight ? "default" : "outline"}>
                <Link href="/login">Start trial</Link>
              </Button>
            </article>
          );
        })}
      </div>
    </div>
  );
}

function ToggleButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-3 py-1.5 transition-colors ${active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"}`}
    >
      {children}
    </button>
  );
}
