"use client";

import { useState } from "react";
import Link from "next/link";
import { Activity, BarChart3, Bell, Bookmark, CalendarClock, CalendarDays, ChevronRight, CreditCard, Layers, Scissors, KeyRound, ShieldCheck, Sparkles, TrendingUp, Users } from "lucide-react";

type HubLink = {
  href: string;
  label: string;
  description: string;
  icon: typeof Activity;
  // Separate app under the same domain: full page load, not client routing.
  external?: boolean;
  adminOnly?: boolean;
};

const sections: { title: string; links: HubLink[] }[] = [
  {
    title: "Create",
    links: [
      { href: "/dashboard/compose", label: "Library", description: "Saved posts, drafts and ideas.", icon: Bookmark },
      { href: "/dashboard/clips", label: "Clips", description: "Cut short clips from your videos.", icon: Scissors },
      { href: "/dashboard/autopilot", label: "Content Autopilot", description: "Let Sozal draft posts for you to approve.", icon: Sparkles },
    ],
  },
  {
    title: "Planning",
    links: [
      { href: "/dashboard/upcoming", label: "Next 30 days", description: "Everything scheduled for the coming month.", icon: CalendarClock },
      { href: "/dashboard/calendar", label: "Calendar", description: "Month view of scheduled and published posts.", icon: CalendarDays },
    ],
  },
  {
    title: "Insights",
    links: [
      { href: "/dashboard/analytics", label: "Analytics", description: "Reach, engagement and growth across accounts.", icon: BarChart3 },
      { href: "/dashboard/stats", label: "Detailed stats", description: "Per-account metrics with notes and sync status.", icon: TrendingUp },
    ],
  },
  {
    title: "Workspace",
    links: [
      { href: "/dashboard/brands", label: "Brands", description: "Add and manage the brands in your workspace.", icon: Layers },
      { href: "/dashboard/team", label: "Team", description: "Invite teammates and manage roles.", icon: Users },
      { href: "/dashboard/billing", label: "Billing", description: "Plan, invoices and payment details.", icon: CreditCard },
      { href: "/dashboard/notifications", label: "Notifications", description: "Alerts about posts, accounts and approvals.", icon: Bell },
    ],
  },
  {
    title: "System",
    links: [
      { href: "/dashboard/settings#api-integrations", label: "API Integrations", description: "API tokens and endpoints to link Sozal to external apps.", icon: KeyRound },
      { href: "/dashboard/settings/jobs", label: "Jobs & activity", description: "Background publishing, syncs and connection checks, with retries.", icon: Activity },
      { href: "/admin", label: "Admin", description: "Platform administration.", icon: ShieldCheck, adminOnly: true },
    ],
  },
];

const cardClass = "flex items-center gap-3 rounded-xl bg-card px-4 py-3.5 text-sm border border-border shadow-card hover:border-border-strong";

function HubCard({ link }: { link: HubLink }) {
  const body = (
    <>
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary">
        <link.icon className="size-4" strokeWidth={1.75} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{link.label}</span>
        <span className="block text-[12px] text-muted-foreground">{link.description}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </>
  );
  if (link.external) {
    return (
      <a href={link.href} className={cardClass}>
        {body}
      </a>
    );
  }
  return (
    <Link href={link.href} className={cardClass}>
      {body}
    </Link>
  );
}

export function SettingsHub({ isAdmin }: { isAdmin: boolean }) {
  const visible = sections
    .map((section) => ({ ...section, links: section.links.filter((link) => !link.adminOnly || isAdmin) }))
    .filter((section) => section.links.length > 0);
  const [activeTitle, setActiveTitle] = useState(visible[0]?.title);
  const active = visible.find((section) => section.title === activeTitle) ?? visible[0];
  if (!active) return null;
  const tabId = (title: string) => `tools-tab-${title.toLowerCase()}`;
  return (
    <section className="space-y-3" aria-labelledby="more-tools-heading">
      <h2 id="more-tools-heading" className="text-base font-semibold text-foreground">All tools</h2>
      <div role="tablist" aria-label="All tools" className="-mx-1 flex gap-1 overflow-x-auto border-b border-border px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {visible.map((section) => {
          const selected = section.title === active.title;
          return (
            <button
              key={section.title}
              type="button"
              role="tab"
              id={tabId(section.title)}
              aria-selected={selected}
              aria-controls="tools-tabpanel"
              onClick={() => setActiveTitle(section.title)}
              className={`-mb-px shrink-0 border-b-2 px-3.5 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${selected ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}
            >
              {section.title}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id="tools-tabpanel" aria-labelledby={tabId(active.title)} className="grid gap-2 pt-1 md:grid-cols-2">
        {active.links.map((link) => (
          <HubCard key={link.href} link={link} />
        ))}
      </div>
    </section>
  );
}
