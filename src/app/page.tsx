import type { Metadata } from "next";
import Link from "next/link";
import { BarChart3, Building2, CalendarDays, FileSpreadsheet, Share2, Users } from "lucide-react";

import { PricingTable } from "@/components/marketing/pricing-table";
import { ProductPreview } from "@/components/marketing/product-preview";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { APP_DESCRIPTION, APP_NAME, APP_TAGLINE } from "@/lib/brand";

export const metadata: Metadata = {
  title: `${APP_NAME} — ${APP_TAGLINE}`,
  description: APP_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: {
    title: `${APP_NAME} — ${APP_TAGLINE}`,
    description: APP_DESCRIPTION,
    url: "/",
    type: "website",
  },
};

const features = [
  { icon: CalendarDays, title: "See the whole week", line: "Drag a post to another day. The time of day stays." },
  { icon: Share2, title: "Post once, everywhere", line: "Write it once and send it to every account you choose." },
  { icon: FileSpreadsheet, title: "Fill it from Excel", line: "Upload a spreadsheet and the month lands on the calendar." },
  { icon: Building2, title: "A home per brand", line: "Each brand keeps its own accounts, people, and calendar." },
  { icon: Users, title: "Let the team in", line: "Editors schedule. Viewers can look. You stay in charge." },
  { icon: BarChart3, title: "Know what worked", line: "Likes, comments, and views, when the network sends them." },
];

const faqs = [
  {
    q: "Do I pay extra for each account?",
    a: "No. One price covers the accounts in your plan, up to ten per brand.",
  },
  {
    q: "Can one brand have two Instagrams?",
    a: "Yes. Two on the same network count as two of those ten.",
  },
  {
    q: "What if a post doesn’t go out?",
    a: "It stays on the calendar, with the reason, and you can send it again.",
  },
  {
    q: "Is the trial really free?",
    a: "Seven days, no card. You start with one brand.",
  },
  {
    q: "Can I pay in rupees?",
    a: "Yes. Every plan is listed in rupees and dollars. A year is two months free.",
  },
];

export default function HomePage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: APP_NAME,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    description: APP_DESCRIPTION,
    offers: { "@type": "Offer", price: "9", priceCurrency: "USD" },
  };

  return (
    <div className="flex min-h-full flex-col">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <SiteHeader />
      <main id="main" tabIndex={-1} className="outline-none">
        <section className="relative isolate overflow-hidden px-4 pt-14 pb-16 text-center sm:px-6 sm:pt-28 sm:pb-20">
          <div aria-hidden="true" className="bg-hero-gradient pointer-events-none absolute inset-x-0 top-0 -z-10 h-[560px]" />
          <p className="mx-auto mb-5 inline-flex items-center gap-2 rounded-full border border-brand-300 bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />
            Social scheduling for every brand you run
          </p>
          <h1 className="mx-auto max-w-[720px] text-[34px] leading-[1.15] font-semibold tracking-[-0.02em] text-balance sm:text-5xl sm:leading-[58px]">
            {APP_TAGLINE}
          </h1>
          <p className="mx-auto mt-4 max-w-md text-base leading-relaxed text-ink-secondary">
            Schedule every account here, at one fair price.
          </p>
          <Link
            href="/login"
            className="mt-8 inline-flex h-[46px] items-center rounded-full bg-primary px-7 text-[15px] font-medium text-primary-foreground shadow-[0_4px_14px_rgba(255,90,31,0.28)] transition-colors hover:bg-primary-hover active:bg-primary-active"
          >
            Start a 7-day trial
          </Link>
          <ProductPreview />
        </section>

        <section id="features" className="border-y border-border bg-card">
          <div className="mx-auto max-w-[1400px] px-4 py-16 sm:px-6 md:py-28">
            <h2 className="text-center text-2xl leading-snug font-semibold tracking-[-0.02em] sm:text-[28px]">
              One calendar.
              <span className="mt-1 block text-muted-foreground">Every brand you run.</span>
            </h2>
            <ul className="mx-auto mt-10 grid max-w-5xl gap-x-12 gap-y-8 sm:mt-14 sm:grid-cols-2 sm:gap-y-10 lg:grid-cols-3">
              {features.map((feature) => (
                <li key={feature.title}>
                  <span className="grid size-9 place-items-center rounded-lg border border-brand-300 bg-brand-50 text-primary">
                    <feature.icon className="size-4" aria-hidden="true" />
                  </span>
                  <p className="mt-3 text-base font-semibold tracking-[-0.01em]">{feature.title}</p>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">{feature.line}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="pricing">
          <div className="mx-auto max-w-[1400px] px-4 py-16 text-center sm:px-6 md:py-28">
            <h2 className="text-2xl font-semibold tracking-[-0.02em] sm:text-[28px] md:text-4xl">
              A fair price
              <span className="mt-1 block text-muted-foreground">Not per person. Not per account.</span>
            </h2>
            <div className="mt-12 text-left">
              <PricingTable />
            </div>
          </div>
        </section>

        <section id="faq" className="border-y border-border bg-card">
          <div className="mx-auto grid max-w-[1400px] gap-10 px-4 py-16 sm:px-6 md:py-28 lg:grid-cols-[0.8fr_1.2fr]">
            <div>
              <h2 className="text-2xl font-semibold tracking-[-0.02em] sm:text-[28px]">
                Questions
                <span className="mt-1 block text-muted-foreground">Before you start.</span>
              </h2>
              <Link
                href="/login"
                className="mt-8 inline-flex h-[46px] items-center rounded-full bg-primary px-7 text-[15px] font-medium text-primary-foreground shadow-[0_4px_14px_rgba(255,90,31,0.28)] transition-colors hover:bg-primary-hover active:bg-primary-active"
              >
                Start the trial
              </Link>
            </div>
            <div className="space-y-2">
              {faqs.map((item) => (
                <details key={item.q} className="group rounded-xl border border-transparent px-2 py-3 transition-colors open:border-border open:bg-background open:px-5 open:py-4">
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
        </section>

        <section className="px-4 py-16 text-center sm:px-6 md:py-24">
          <p className="text-2xl font-semibold tracking-[-0.02em] text-muted-foreground sm:text-[28px]">
            Seven days free.
            <span className="mt-1 block text-foreground">Start the trial.</span>
          </p>
          <Link
            href="/login"
            className="mt-8 inline-flex h-[46px] items-center rounded-full bg-primary px-7 text-[15px] font-medium text-primary-foreground shadow-[0_4px_14px_rgba(255,90,31,0.28)] transition-colors hover:bg-primary-hover active:bg-primary-active"
          >
            Start a 7-day trial
          </Link>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
