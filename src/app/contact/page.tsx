import type { Metadata } from "next";

import { ContactForm } from "@/components/marketing/contact-form";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { OWNER_NAME } from "@/lib/brand";
import { env } from "@/lib/env";

export const metadata: Metadata = {
  title: "Contact",
  description: `Write to ${OWNER_NAME} about Sozal.`,
  alternates: { canonical: "/contact" },
};

export default function ContactPage() {
  const email = env("CONTACT_EMAIL") ?? "samay@sozal.pro";
  return (
    <div className="flex min-h-full flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-xl flex-1 px-6 py-16">
        <h1 className="text-4xl font-normal tracking-[-0.03em]">Contact</h1>
        <p className="mt-3 text-muted-foreground">
          {OWNER_NAME} reads these. You can also email <a className="underline" href={`mailto:${email}`}>{email}</a>.
        </p>
        <div className="mt-8">
          <ContactForm />
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
