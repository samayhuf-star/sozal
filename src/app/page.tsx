import type { Metadata } from "next";
import Link from "next/link";
import { BarChart3, Building2, CalendarDays, FileSpreadsheet, Share2, Users } from "lucide-react";

import { PricingTable } from "@/components/marketing/pricing-table";
import { ProductPreview } from "@/components/marketing/product-preview";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { Button } from "@/components/ui/button";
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
      <main>
        <section className="reveal mx-auto grid max-w-6xl items-center gap-16 px-6 py-24 lg:grid-cols-[1fr_1fr] lg:py-32">
          <div>
            <h1 className="max-w-xl text-5xl font-semibold tracking-tight text-balance sm:text-6xl">{APP_TAGLINE}</h1>
            <p className="mt-5 text-lg text-muted-foreground">Schedule every account here, at one fair price.</p>
            <div className="mt-8">
              <Button asChild size="lg">
                <Link href="/login">Start a 7-day trial</Link>
              </Button>
            </div>
          </div>
          <ProductPreview />
        </section>

        <section id="features" className="reveal border-t border-border">
          <div className="mx-auto max-w-6xl px-6 py-24">
            <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
              {features.map((feature) => (
                <li key={feature.title} className="flex items-start gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                    <feature.icon className="size-4" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold">{feature.title}</p>
                    <p className="mt-1 text-sm leading-6 text-muted-foreground">{feature.line}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="pricing" className="reveal border-t border-border">
          <div className="mx-auto max-w-6xl px-6 py-24">
            <h2 className="text-3xl font-semibold tracking-tight">A fair price</h2>
            <p className="mt-3 text-sm text-muted-foreground">Not per person. Not per account.</p>
            <div className="mt-10">
              <PricingTable />
            </div>
          </div>
        </section>

        <section id="faq" className="reveal border-t border-border">
          <div className="mx-auto max-w-2xl px-6 py-24">
            <h2 className="text-3xl font-semibold tracking-tight">Questions</h2>
            <div className="mt-8 divide-y divide-border">
              {faqs.map((item) => (
                <details key={item.q} className="group py-4">
                  <summary className="cursor-pointer list-none text-sm font-medium">{item.q}</summary>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">{item.a}</p>
                </details>
              ))}
            </div>
            <p className="mt-16 text-sm text-muted-foreground">
              Seven days free. <Link href="/login" className="font-medium text-foreground underline underline-offset-4">Start the trial.</Link>
            </p>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
