import type { Metadata } from "next";

import { PageFrame, PageIntro } from "@/components/marketing/page-frame";
import { pageMeta, SUPPORT_EMAIL } from "@/lib/site";

export const metadata: Metadata = pageMeta(
  "Security",
  "Sign-in codes, separate brands, and a single email if something looks wrong.",
  "/security",
);

const points = [
  { title: "No password to steal", line: "Sign-in is a one-time code by email. We do not store a password for Sozal." },
  { title: "Brands stay separate", line: "Each brand has its own accounts, files, and people. A viewer cannot publish. An editor cannot change the bill." },
  { title: "Networks keep their own login", line: "Connecting an account opens that network’s own sign-in. Sozal does not ask you to type that password here." },
  { title: "Cards stay with the payment company", line: "We do not store card numbers. Checkout and the billing page are handled by the payment provider." },
  { title: "Tell us", line: `If something looks wrong, email ${SUPPORT_EMAIL}. That is the only address we publish. There is no phone line.` },
];

export default function SecurityPage() {
  return (
    <PageFrame>
      <PageIntro eyebrow="Security" title="Quiet on purpose." sub="The fewer secrets we hold, the less there is to lose." />
      <ul className="mx-auto max-w-[1400px] space-y-3 px-4 pb-20 sm:px-6">
        {points.map((point) => (
          <li key={point.title} className="rounded-[20px] bg-secondary px-6 py-5">
            <h2 className="text-lg font-semibold tracking-[-0.02em]">{point.title}</h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">{point.line}</p>
          </li>
        ))}
      </ul>
    </PageFrame>
  );
}
