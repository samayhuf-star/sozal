import type { Metadata } from "next";

import { PageFrame, PageIntro } from "@/components/marketing/page-frame";
import { pageMeta } from "@/lib/site";

export const metadata: Metadata = pageMeta(
  "Changelog",
  "What changed in Sozal, in plain words.",
  "/changelog",
);

const entries = [
  {
    date: "November 26, 2026",
    title: "The rest of the site",
    body: "Features, about, a short blog, changelog, security, and refunds. The menu and the footer list them.",
  },
  {
    date: "November 26, 2026",
    title: "Phones",
    body: "The marketing calendar becomes a list. The app gets a tab bar. Cards and buttons fit a 375px screen.",
  },
  {
    date: "November 25, 2026",
    title: "Paper and ink",
    body: "One look for the site and the app. The home of the app is an approval queue: skip, or approve.",
  },
  {
    date: "November 2026",
    title: "Sozal",
    body: "One calendar, three plans, a seven-day trial. Brands, a team, and a bill that is not per person.",
  },
];

export default function ChangelogPage() {
  return (
    <PageFrame>
      <PageIntro eyebrow="Changelog" title="What changed." sub="Short notes. The product, not a press release." />
      <ol className="mx-auto max-w-[1400px] px-4 pb-20 sm:px-6">
        {entries.map((entry) => (
          <li key={entry.title} className="border-t border-foreground/10 py-8">
            <p className="text-xs text-muted-foreground">{entry.date}</p>
            <h2 className="mt-2 text-xl font-semibold tracking-[-0.02em]">{entry.title}</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">{entry.body}</p>
          </li>
        ))}
      </ol>
    </PageFrame>
  );
}
