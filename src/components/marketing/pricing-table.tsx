"use client";

import Link from "next/link";
import { useState } from "react";

import { cueMascot } from "@/lib/mascot";
import { PLAN_LIST, type CurrencyCode } from "@/lib/pricing";

export function PricingTable() {
  const [currency, setCurrency] = useState<CurrencyCode>("usd");

  return (
    <div>
      <div className="flex flex-wrap items-center justify-center gap-4">
        <p className="text-sm text-muted-foreground">Pay for the year and get two months free.</p>
        <div className="flex rounded-full bg-secondary p-1 text-sm">
          <ToggleButton active={currency === "usd"} onClick={() => setCurrency("usd")}>USD</ToggleButton>
          <ToggleButton active={currency === "inr"} onClick={() => setCurrency("inr")}>INR</ToggleButton>
        </div>
      </div>
      <div className="mt-10 grid gap-4 lg:grid-cols-3">
        {PLAN_LIST.map((plan) => {
          const price = plan.prices[currency].month;
          const featured = plan.highlight;
          return (
            <article
              key={plan.id}
              onMouseEnter={() => cueMascot("excited", 1600)}
              className={`flex flex-col rounded-[20px] p-6 sm:p-8 ${featured ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground"}`}
            >
              <h3 className="text-lg font-normal tracking-tight">{plan.name}</h3>
              <p className={`mt-1 text-sm ${featured ? "text-primary-foreground/70" : "text-muted-foreground"}`}>{plan.description}</p>
              <p className="mt-8 text-4xl font-normal tracking-[-0.03em] sm:text-5xl">
                {plan.id === "enterprise" ? <span className={`mr-2 text-base ${featured ? "text-primary-foreground/70" : "text-muted-foreground"}`}>From</span> : null}
                {price.label}
              </p>
              <p className={`mt-1 text-sm ${featured ? "text-primary-foreground/70" : "text-muted-foreground"}`}>/ month</p>
              <ul className={`mt-6 space-y-2 border-t pt-6 text-sm ${featured ? "border-white/15 text-primary-foreground/80" : "border-foreground/10 text-muted-foreground"}`}>
                <li>{plan.workspaces} workspace{plan.workspaces === 1 ? "" : "s"}</li>
                <li>{plan.accountsPerWorkspace} accounts each</li>
                <li>{plan.monthlyPosts.toLocaleString()} posts a month</li>
              </ul>
              <Link
                href="/login"
                className={`mt-8 inline-flex h-[46px] items-center justify-center rounded-full px-6 text-[15px] font-medium ${featured ? "bg-background text-foreground" : "bg-primary text-primary-foreground"}`}
              >
                Start trial
              </Link>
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
      className={`rounded-full px-3 py-1.5 transition-colors ${active ? "bg-background text-foreground" : "text-muted-foreground"}`}
    >
      {children}
    </button>
  );
}
