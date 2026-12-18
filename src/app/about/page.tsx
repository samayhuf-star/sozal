import type { Metadata } from "next";
import Link from "next/link";

import { PageFrame, PageIntro } from "@/components/marketing/page-frame";
import { OWNER_NAME } from "@/lib/brand";
import { ENTITY_NAME, ENTITY_PLACE, pageMeta, SUPPORT_EMAIL } from "@/lib/site";

export const metadata: Metadata = pageMeta(
  "About",
  `${OWNER_NAME} builds Sozal at ${ENTITY_NAME} in Delhi. One calendar for every brand, at one fair price.`,
  "/about",
);

export default function AboutPage() {
  return (
    <PageFrame>
      <PageIntro
        eyebrow="About"
        title="A calendar for the brands you actually run."
        sub="Sozal is the desk where a week of posts gets planned, checked, and sent. Not a pile of tools. One calendar."
      />
      <div className="mx-auto grid max-w-[1400px] gap-4 px-4 pb-20 sm:px-6 lg:grid-cols-3">
        <article className="rounded-[20px] bg-secondary p-6 sm:p-8">
          <h2 className="text-xl font-semibold tracking-[-0.02em]">Who</h2>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">{OWNER_NAME} makes Sozal. The company is {ENTITY_NAME}, {ENTITY_PLACE}.</p>
        </article>
        <article className="rounded-[20px] bg-secondary p-6 sm:p-8">
          <h2 className="text-xl font-semibold tracking-[-0.02em]">What it is for</h2>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">People who post for more than one brand, and do not want a new login or a new bill for each of them.</p>
        </article>
        <article className="rounded-[20px] bg-secondary p-6 sm:p-8">
          <h2 className="text-xl font-semibold tracking-[-0.02em]">How to reach us</h2>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Email only. <a className="text-foreground" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
          </p>
          <Link href="/contact" className="mt-4 inline-flex text-sm font-medium">Write to us</Link>
        </article>
      </div>
    </PageFrame>
  );
}
