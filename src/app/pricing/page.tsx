import type { Metadata } from "next";
import Link from "next/link";

import { PageFrame, PageIntro } from "@/components/marketing/page-frame";
import { PricingTable } from "@/components/marketing/pricing-table";
import { APP_NAME } from "@/lib/brand";
import { PLAN_LIST } from "@/lib/pricing";
import { pageMeta } from "@/lib/site";

export const metadata: Metadata = pageMeta(
  "Pricing",
  `Individual, Agency, and Enterprise plans for ${APP_NAME}, in rupees and dollars. A year is two months free.`,
  "/pricing",
);

const faqs = [
  { q: "Do I pay extra for each account?", a: "No. One price covers the accounts in your plan, up to ten per brand." },
  { q: "Can one brand have two Instagrams?", a: "Yes. Two on the same network count as two of those ten." },
  { q: "Is the trial really free?", a: "Seven days, no card. You start with one brand." },
  { q: "Can I pay in rupees?", a: "Yes. Every plan is listed in rupees and dollars." },
  { q: "What does a year cost?", a: "Ten times the month. That is two months free." },
];

const rows = [
  { label: "Brands", value: (plan: (typeof PLAN_LIST)[number]) => String(plan.workspaces) },
  { label: "Accounts each", value: (plan: (typeof PLAN_LIST)[number]) => String(plan.accountsPerWorkspace) },
  { label: "Posts a month", value: (plan: (typeof PLAN_LIST)[number]) => plan.monthlyPosts.toLocaleString() },
  { label: "Monthly, USD", value: (plan: (typeof PLAN_LIST)[number]) => plan.prices.usd.month.label },
  { label: "Monthly, INR", value: (plan: (typeof PLAN_LIST)[number]) => plan.prices.inr.month.label },
];

export default function PricingPage() {
  return (
    <PageFrame>
      <PageIntro
        eyebrow="Pricing"
        title="A fair price."
        sub="Not per person. Not per account. One bill for the brands in the plan."
      />
      <div className="mx-auto max-w-[1400px] px-4 pb-16 sm:px-6">
        <PricingTable />
        <h2 className="mt-20 text-2xl font-semibold tracking-[-0.02em] sm:text-[28px]">
          Side by side
          <span className="mt-1 block text-base tracking-normal text-muted-foreground">The same limits, written out.</span>
        </h2>
        <div className="mt-8 overflow-x-auto rounded-[20px] bg-secondary">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead>
              <tr>
                <th className="px-5 py-4 font-medium text-muted-foreground"> </th>
                {PLAN_LIST.map((plan) => (
                  <th key={plan.id} className="px-5 py-4 font-medium">{plan.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label} className="border-t border-foreground/10">
                  <th className="px-5 py-4 font-normal text-muted-foreground">{row.label}</th>
                  {PLAN_LIST.map((plan) => (
                    <td key={plan.id} className="px-5 py-4">{row.value(plan)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-20 grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
          <h2 className="text-2xl font-semibold tracking-[-0.02em] sm:text-[28px]">
            Questions
            <span className="mt-1 block text-muted-foreground">Before you start.</span>
          </h2>
          <div className="space-y-2">
            {faqs.map((item) => (
              <details key={item.q} className="group rounded-2xl px-2 py-3 open:bg-secondary open:px-5 open:py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-left text-[15px] font-medium">
                  <span className="min-w-0">{item.q}</span>
                  <span className="shrink-0 text-muted-foreground group-open:hidden">+</span>
                  <span className="hidden shrink-0 text-muted-foreground group-open:inline">×</span>
                </summary>
                <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">{item.a}</p>
              </details>
            ))}
          </div>
        </div>
        <p className="mt-16 text-sm text-muted-foreground">
          Seven days free. <Link href="/login" className="font-medium text-foreground">Start the trial.</Link>
        </p>
      </div>
    </PageFrame>
  );
}
