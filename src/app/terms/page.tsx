import type { Metadata } from "next";

import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { APP_NAME, OWNER_NAME } from "@/lib/brand";

export const metadata: Metadata = {
  title: "Terms",
  description: `The terms for using ${APP_NAME}.`,
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <div className="flex min-h-full flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16">
        <p className="text-sm text-muted-foreground">The agreement for using {APP_NAME}. This is not legal advice.</p>
        <h1 className="mt-2 text-4xl font-normal tracking-[-0.03em]">Terms</h1>
        <div className="mt-8 space-y-4 text-sm leading-7 text-muted-foreground">
          <p>By using {APP_NAME} you agree to publish only content you have the right to post. {OWNER_NAME} can suspend an account that abuses the product or the networks it posts to.</p>
          <p>Plans, limits, and prices are the ones shown in the app when you subscribe. Yearly billing is ten times the monthly price. A new account starts a 7-day trial.</p>
          <p>Publishing depends on Post for Me and on the social networks. A network can reject a post. {APP_NAME} shows the failure and lets you retry. It does not promise that every network will accept every file.</p>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
