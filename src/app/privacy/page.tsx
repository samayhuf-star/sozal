import type { Metadata } from "next";

import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { APP_NAME, OWNER_NAME } from "@/lib/brand";

export const metadata: Metadata = {
  title: "Privacy",
  description: `How ${APP_NAME} handles your account, posts, and files.`,
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <div className="flex min-h-full flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16">
        <p className="text-sm text-muted-foreground">How we handle your account. This is not legal advice.</p>
        <h1 className="mt-2 text-4xl font-normal tracking-[-0.03em]">Privacy</h1>
        <div className="mt-8 space-y-4 text-sm leading-7 text-muted-foreground">
          <p>{APP_NAME} is operated by {OWNER_NAME}.</p>
          <p>We store your email, the brands you belong to, the posts you schedule, and the files you upload. Sign-in uses a one-time code. We do not store a password.</p>
          <p>Network logins stay with Post for Me. Sozal does not put those passwords in your browser.</p>
          <p>Payments are processed by Stripe. Email is sent through our mail provider. Uploaded images and video are stored so they can be attached to a post.</p>
          <p>To ask for a copy or deletion of your account, use the contact page.</p>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
