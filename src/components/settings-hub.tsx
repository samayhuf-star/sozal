import Link from "next/link";
import { Activity, BarChart3, Bell, Bookmark, CalendarClock, CalendarDays, ChevronRight, CreditCard, Layers, Scissors, ShieldCheck, Sparkles, TrendingUp, Users } from "lucide-react";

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
  return (
    <section className="space-y-5" aria-labelledby="more-tools-heading">
      <h2 id="more-tools-heading" className="text-base font-semibold text-foreground">All tools</h2>
      {sections.map((section) => {
        const links = section.links.filter((link) => !link.adminOnly || isAdmin);
        if (links.length === 0) return null;
        return (
          <div key={section.title} className="space-y-2">
            <h3 className="px-1 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">{section.title}</h3>
            <div className="grid gap-2 md:grid-cols-2">
              {links.map((link) => (
                <HubCard key={link.href} link={link} />
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}
