import type { Metadata } from "next";

import { PageFrame, PageIntro } from "@/components/marketing/page-frame";
import { APP_NAME, OWNER_NAME } from "@/lib/brand";
import { ENTITY_NAME, ENTITY_PLACE, pageMeta, SUPPORT_EMAIL } from "@/lib/site";

export const metadata: Metadata = pageMeta(
  "Privacy",
  `How ${APP_NAME} handles your account. ${ENTITY_NAME}, ${ENTITY_PLACE}. Grievance officer ${OWNER_NAME}.`,
  "/privacy",
);

export default function PrivacyPage() {
  return (
    <PageFrame>
      <PageIntro
        eyebrow="Privacy"
        title="What we keep, and who to ask."
        sub="This explains the product. It is not legal advice."
      />
      <div className="mx-auto max-w-2xl space-y-4 px-4 pb-20 text-sm leading-7 text-muted-foreground sm:px-6">
        <p>{APP_NAME} is operated by {ENTITY_NAME}, {ENTITY_PLACE}. {OWNER_NAME} is the owner and the grievance officer. The only published contact is <a className="text-foreground" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>. We do not publish a phone number.</p>
        <p>We store your email, your name if you add one, the brands you belong to, the posts you schedule, and the files you upload so a post can use them. Sign-in uses a one-time code. We do not store a password.</p>
        <p>Connecting a social account uses that network’s own sign-in. We keep the connection so Sozal can publish for you. We do not ask you to type the network password into Sozal.</p>
        <p>Payments are processed by our payment provider. We store the plan, the status, and the customer reference, not your card number. Email is sent through our mail provider.</p>
        <p>To ask for a copy of your account, or for deletion, email the grievance officer at {SUPPORT_EMAIL}. We will reply by email.</p>
      </div>
    </PageFrame>
  );
}
