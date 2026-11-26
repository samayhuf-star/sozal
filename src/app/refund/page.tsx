import type { Metadata } from "next";

import { PageFrame, PageIntro } from "@/components/marketing/page-frame";
import { ENTITY_NAME, pageMeta, SUPPORT_EMAIL } from "@/lib/site";

export const metadata: Metadata = pageMeta(
  "Refunds",
  "The trial is free. A mistaken first charge can be refunded within 7 days if you write to us and have not published.",
  "/refund",
);

export default function RefundPage() {
  return (
    <PageFrame>
      <PageIntro
        eyebrow="Refunds"
        title="The trial is free. A mistake can be undone."
        sub={`${ENTITY_NAME} bills the plans shown on the pricing page. This page is the refund rule. It is not a substitute for advice.`}
      />
      <div className="mx-auto max-w-2xl space-y-4 px-4 pb-20 text-sm leading-7 text-muted-foreground sm:px-6">
        <p>The seven-day trial does not need a card. There is nothing to refund until you choose a paid plan.</p>
        <p>If the first charge was a mistake, email {SUPPORT_EMAIL} within 7 days and before you have published on that plan. We refund that charge.</p>
        <p>After that, cancel in billing. The plan runs until the end of the period you already paid for. We do not refund a month or a year that has already been used.</p>
        <p>A year is ten times the monthly price, which is two months included. Cancelling a yearly plan does not return the months you have already had.</p>
        <p>Write to <a className="text-foreground" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>. We do not publish a phone number.</p>
      </div>
    </PageFrame>
  );
}
