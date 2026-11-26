import type { Metadata } from "next";

import { PageFrame, PageIntro } from "@/components/marketing/page-frame";
import { APP_NAME, OWNER_NAME } from "@/lib/brand";
import { ENTITY_NAME, ENTITY_PLACE, pageMeta, SUPPORT_EMAIL } from "@/lib/site";

export const metadata: Metadata = pageMeta(
  "Terms",
  `The terms for using ${APP_NAME}, operated by ${ENTITY_NAME}, ${ENTITY_PLACE}.`,
  "/terms",
);

export default function TermsPage() {
  return (
    <PageFrame>
      <PageIntro
        eyebrow="Terms"
        title="The agreement, in short."
        sub="By using Sozal you agree to this. It is not legal advice."
      />
      <div className="mx-auto max-w-2xl space-y-4 px-4 pb-20 text-sm leading-7 text-muted-foreground sm:px-6">
        <p>{APP_NAME} is offered by {ENTITY_NAME}, {ENTITY_PLACE}. {OWNER_NAME} is the owner and the grievance officer. Write to <a className="text-foreground" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>. We do not publish a phone number.</p>
        <p>Post only what you have the right to post. {ENTITY_NAME} can suspend an account that abuses the product or the networks it posts to.</p>
        <p>Plans, limits, and prices are the ones shown when you subscribe. A year is ten times the monthly price. A new account starts a 7-day trial and does not need a card. Refunds follow the refund page.</p>
        <p>A network can reject a post. {APP_NAME} keeps it on the calendar, shows the reason when we have one, and lets you try again. We do not promise that every network will accept every file.</p>
        <p>The people you invite can do only what their role allows. You are responsible for the people you add to a brand.</p>
      </div>
    </PageFrame>
  );
}
