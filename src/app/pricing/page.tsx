import type { Metadata } from "next";

import { PricingTable } from "@/components/marketing/pricing-table";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { APP_NAME } from "@/lib/brand";

export const metadata: Metadata = {
  title: "Pricing",
  description: `Individual, Agency, and Enterprise plans for ${APP_NAME}, in USD or INR, billed monthly or yearly.`,
  alternates: { canonical: "/pricing" },
};

export default function PricingPage() {
  return (
    <div className="flex min-h-full flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-16">
        <h1 className="text-4xl font-normal tracking-[-0.03em]">Pricing</h1>
        <p className="mt-3 max-w-2xl text-muted-foreground">
          One subscription covers the workspaces in the plan. Accounts inside a workspace are not an extra line item, up to ten per brand.
        </p>
        <div className="mt-10">
          <PricingTable />
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
