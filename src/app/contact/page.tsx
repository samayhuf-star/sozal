import type { Metadata } from "next";

import { ContactForm } from "@/components/marketing/contact-form";
import { PageFrame, PageIntro } from "@/components/marketing/page-frame";
import { pageMeta, SUPPORT_EMAIL } from "@/lib/site";

export const metadata: Metadata = pageMeta(
  "Contact",
  `Email ${SUPPORT_EMAIL}. No phone. We reply by email.`,
  "/contact",
);

export default function ContactPage() {
  return (
    <PageFrame>
      <PageIntro
        eyebrow="Contact"
        title="Write to us."
        sub="Email is the way in. There is no phone number."
      />
      <div className="mx-auto grid max-w-[1400px] gap-10 px-4 pb-20 sm:px-6 lg:grid-cols-[0.8fr_1fr]">
        <p className="text-sm leading-6 text-muted-foreground">
          <a className="text-base text-foreground" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
          <span className="mt-2 block">Samay Vashsht reads these. Rizwiz Enterprises, Delhi.</span>
        </p>
        <div className="max-w-xl rounded-[24px] bg-secondary p-6 sm:p-8">
          <ContactForm />
        </div>
      </div>
    </PageFrame>
  );
}
