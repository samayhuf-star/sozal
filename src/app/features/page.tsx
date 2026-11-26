import type { Metadata } from "next";
import Link from "next/link";
import { BarChart3, Building2, CalendarDays, FileSpreadsheet, Share2, Users, Webhook } from "lucide-react";

import { PageFrame, PageIntro } from "@/components/marketing/page-frame";
import { pageMeta } from "@/lib/site";

export const metadata: Metadata = pageMeta(
  "Features",
  "One calendar, every account, a home for each brand, and a team that can help without taking over.",
  "/features",
);

const features = [
  {
    icon: CalendarDays,
    title: "See the whole week",
    line: "Drag a post to another day. The time of day stays.",
    detail: "Month, week, or a plain list. Drafts, scheduled posts, and the ones that did not go out sit on the same calendar.",
  },
  {
    icon: Share2,
    title: "Post once, everywhere",
    line: "Write it once and send it to every account you choose.",
    detail: "Change the words for one network only when that network needs a shorter line or a different title.",
  },
  {
    icon: FileSpreadsheet,
    title: "Fill it from Excel",
    line: "Upload a spreadsheet and the month lands on the calendar.",
    detail: "A row is a post. Columns are the date, the time, the caption, and the accounts. You can still drag anything after it lands.",
  },
  {
    icon: Building2,
    title: "A home per brand",
    line: "Each brand keeps its own accounts, people, and calendar.",
    detail: "Switch brands from the sidebar. Nothing from one brand leaks into the next.",
  },
  {
    icon: Users,
    title: "Let the team in",
    line: "Editors schedule. Viewers can look. You stay in charge.",
    detail: "Owners and admins connect accounts and manage the bill. Everyone else gets the access you give them.",
  },
  {
    icon: BarChart3,
    title: "Know what worked",
    line: "Likes, comments, and views, when the network sends them.",
    detail: "If a network did not send a number, the cell stays blank. A blank is not a zero.",
  },
];

export default function FeaturesPage() {
  return (
    <PageFrame>
      <PageIntro
        eyebrow="Features"
        title="The calendar, and the people around it."
        sub="Schedule every account from one place. Keep each brand in its own home."
      />
      <div className="mx-auto max-w-[1400px] px-4 pb-8 sm:px-6">
        <ul className="grid gap-4 lg:grid-cols-2">
          {features.map((feature, index) => (
            <li key={feature.title} className={`rounded-[20px] p-6 sm:p-8 ${index % 2 === 0 ? "bg-secondary" : "bg-background shadow-[0_0_0_1px_#1e1d1c0f]"}`}>
              <feature.icon className="size-4" aria-hidden="true" />
              <h2 className="mt-4 text-xl font-normal tracking-[-0.02em]">{feature.title}</h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{feature.line}</p>
              <p className="mt-3 text-sm leading-6 text-foreground">{feature.detail}</p>
            </li>
          ))}
          <li className="rounded-[20px] bg-secondary p-6 sm:p-8 lg:col-span-2">
            <div className="flex items-center gap-2">
              <Webhook className="size-4" aria-hidden="true" />
              <span className="rounded-full bg-background px-2.5 py-0.5 text-xs text-muted-foreground">Soon</span>
            </div>
            <h2 className="mt-4 text-xl font-normal tracking-[-0.02em]">API and webhooks</h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">Connect your own tools, and hear when a post goes out or fails. This is on the way.</p>
          </li>
        </ul>
        <p className="mt-12 text-sm text-muted-foreground">
          Seven days free. <Link href="/login" className="font-medium text-foreground">Start the trial.</Link>
        </p>
      </div>
    </PageFrame>
  );
}
