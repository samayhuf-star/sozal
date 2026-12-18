"use client";

import { TrendingUp } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Activity, AtSign, BarChart3, Bell, Bookmark, Building2, CalendarDays, CreditCard, History, Inbox, Layers, Menu, Scissors, Sparkles, Users, Video, X } from "lucide-react";

import { logout } from "@/actions/auth";
import { AlertBanners } from "@/components/alert-banners";
import { BrandSwitcher } from "@/components/brand-switcher";
import { BrandTabs } from "@/components/brand-tabs";
import { NotificationBell } from "@/components/notification-bell";
import type { DashboardAlert } from "@/lib/alerts";
import type { NotificationView } from "@/lib/notifications";
import { PageEnter } from "@/components/page-enter";
import { ThemeToggle } from "@/components/theme-toggle";
import { BrandMark } from "@/components/brand-mark";

const top = [
  { href: "/dashboard/settings", label: "Business Profile", icon: Building2 },
  { href: "/dashboard/compose", label: "Library", icon: Bookmark },
  { href: "/dashboard/clips", label: "Clips", icon: Scissors },
];

const publish = [
  { href: "/dashboard", label: "Queue", icon: Inbox },
  { href: "/dashboard/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/dashboard/upcoming", label: "Next 30 days", icon: CalendarDays },
  { href: "/dashboard/autopilot", label: "Content Autopilot", icon: Sparkles },
  { href: "/dashboard/history", label: "Post history", icon: History },
  { href: "/dashboard/accounts", label: "Accounts", icon: AtSign },
  { href: "/dashboard/stats", label: "Stats", icon: TrendingUp },
  { href: "/dashboard/analytics", label: "Analytics", icon: BarChart3 },
  // Separate app served under the same domain: full page load, not client routing.
  { href: "/youtube", label: "YouTube", icon: Video, external: true },
  { href: "/dashboard/team", label: "Team", icon: Users },
  { href: "/dashboard/billing", label: "Billing", icon: CreditCard },
];

const manage = [
  { href: "/dashboard/brands", label: "Brands", icon: Layers },
  { href: "/dashboard/notifications", label: "Notifications", icon: Bell },
  { href: "/dashboard/settings/jobs", label: "Jobs & activity", icon: Activity },
];

export interface ShellMembership {
  id: string;
  name: string;
  role: string;
  logoUrl?: string | null;
}

export function AppShell({
  user,
  memberships,
  workspace,
  all,
  demo,
  canCreateBrand,
  brandLimitMessage,
  notifications,
  unread,
  alerts,
  children,
}: {
  user: { email: string; name: string | null; isAdmin: boolean };
  memberships: ShellMembership[];
  workspace: { id: string; name: string; role: string; logoUrl?: string | null };
  all: boolean;
  demo: boolean;
  canCreateBrand: boolean;
  brandLimitMessage: string;
  notifications: NotificationView[];
  unread: number;
  alerts: DashboardAlert[];
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const brandList = memberships.map((member) => ({ id: member.id, name: member.name, logoUrl: member.logoUrl }));

  const tabs = [
    { href: "/dashboard", label: "Queue", icon: Inbox },
    { href: "/dashboard/calendar", label: "Calendar", icon: CalendarDays },
    { href: "/dashboard/compose", label: "New", icon: Bookmark },
    { href: "/dashboard/accounts", label: "Accounts", icon: AtSign },
  ];

  return (
    <div className="min-h-screen overflow-x-clip bg-background md:grid md:grid-cols-[232px_1fr]">
      <aside className="hidden border-r border-sidebar-border bg-sidebar md:sticky md:top-0 md:flex md:h-screen md:flex-col md:overflow-y-auto">
        <NavBody pathname={pathname} user={user} demo={demo} />
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-border bg-card/95 px-3 py-2 backdrop-blur sm:px-8 md:static md:z-auto md:border-b-0 md:bg-transparent md:py-3 md:backdrop-blur-none">
          <span className="shrink-0 md:hidden">
            <BrandMark href="/dashboard" />
          </span>
          <BrandSwitcher
            brands={brandList}
            currentId={workspace.id}
            all={all}
            canCreate={canCreateBrand}
            limitMessage={brandLimitMessage}
          />
          <div className="ml-auto flex items-center gap-1">
            <NotificationBell initial={notifications} unread={unread} />
            <button type="button" className="grid size-9 place-items-center rounded-lg text-ink-secondary hover:bg-secondary hover:text-foreground md:hidden" aria-label="Open navigation" onClick={() => setOpen(true)}>
              <Menu className="size-5" />
            </button>
          </div>
        </header>
        {open ? (
          <div className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-sidebar md:hidden">
            <div className="flex items-center justify-between border-b border-sidebar-border px-4 py-3">
              <BrandMark href="/dashboard" />
              <button type="button" aria-label="Close navigation" onClick={() => setOpen(false)} className="grid size-9 place-items-center rounded-lg text-ink-secondary hover:bg-secondary hover:text-foreground">
                <X className="size-5" />
              </button>
            </div>
            <NavBody pathname={pathname} user={user} demo={demo} onNavigate={() => setOpen(false)} />
          </div>
        ) : null}
        <div className="hidden md:block">
          <BrandTabs
            brands={brandList}
            currentId={workspace.id}
            all={all}
            canCreate={canCreateBrand}
            limitMessage={brandLimitMessage}
          />
        </div>
        <div className="mx-auto w-full max-w-5xl px-4 pt-4 pb-24 sm:px-8 sm:py-8 md:pb-8">
          <AlertBanners alerts={alerts} />
          <PageEnter>{children}</PageEnter>
        </div>
        <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-card/95 backdrop-blur px-1 pt-1 pb-[max(0.35rem,env(safe-area-inset-bottom))] md:hidden">
          {tabs.map((tab) => {
            const active = tab.href === "/dashboard" ? pathname === "/dashboard" : pathname.startsWith(tab.href);
            return (
              <Link key={tab.href} href={tab.href} className={`flex flex-col items-center gap-0.5 rounded-xl px-1 py-1.5 text-[10px] font-medium ${active ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}>
                <tab.icon className="size-4" strokeWidth={1.75} />
                {tab.label}
              </Link>
            );
          })}
          <button type="button" onClick={() => setOpen(true)} className="flex flex-col items-center gap-0.5 rounded-xl px-1 py-1.5 text-[10px] font-medium text-muted-foreground">
            <Menu className="size-4" strokeWidth={1.75} />
            More
          </button>
        </nav>
      </div>
    </div>
  );
}

function NavBody({
  pathname,
  user,
  demo,
  onNavigate,
}: {
  pathname: string;
  user: { email: string; name: string | null; isAdmin: boolean };
  demo: boolean;
  onNavigate?: () => void;
}) {

  return (
    <div className="flex h-full flex-col px-3 py-5">
      <div className="hidden px-2 pb-5 md:block" onClick={onNavigate}>
        <BrandMark href="/dashboard" />
      </div>
      <nav className="mt-1 flex flex-col gap-0.5">
        {top.map((link) => (
          <NavLink key={link.href} {...link} pathname={pathname} onNavigate={onNavigate} />
        ))}
        <p className="mt-6 mb-1.5 px-2.5 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Publish</p>
        {publish.map((link) => (
          <NavLink key={link.href} {...link} pathname={pathname} onNavigate={onNavigate} />
        ))}
        <p className="mt-6 mb-1.5 px-2.5 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Manage</p>
        {manage.map((link) => (
          <NavLink key={link.href} {...link} pathname={pathname} onNavigate={onNavigate} />
        ))}
        {user.isAdmin ? (
          <Link href="/admin" onClick={onNavigate} className="rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-ink-secondary transition-colors hover:bg-secondary hover:text-foreground">
            Admin
          </Link>
        ) : null}
      </nav>
      <div className="mt-auto space-y-3 border-t border-sidebar-border px-2 pt-4">
        {demo ? <p className="text-xs leading-5 text-muted-foreground">Preview workspace. Posts stay in Sozal and are not sent to the networks.</p> : null}
        <p className="truncate text-xs font-medium text-ink-secondary" title={user.email}>{user.name ?? user.email}</p>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <form action={logout}>
            <button type="submit" className="h-8 rounded-lg px-3 text-sm font-medium text-ink-secondary transition-colors hover:bg-secondary hover:text-foreground">Log out</button>
          </form>
        </div>
      </div>
    </div>
  );
}

function NavLink({
  href,
  label,
  icon: Icon,
  external,
  pathname,
  onNavigate,
}: {
  href: string;
  label: string;
  icon: typeof Inbox;
  external?: boolean;
  pathname: string;
  onNavigate?: () => void;
}) {
  // Business Profile (/dashboard/settings) must not light up on /dashboard/settings/jobs.
  const active = href === "/dashboard" || href === "/dashboard/settings" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
  const className = `relative flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition-colors ${active ? "bg-sidebar-accent text-sidebar-accent-foreground before:absolute before:top-1.5 before:bottom-1.5 before:-left-3 before:w-[3px] before:rounded-r-full before:bg-primary" : "text-ink-secondary hover:bg-secondary hover:text-foreground"}`;
  const iconClass = `size-4 ${active ? "text-primary" : "text-muted-foreground"}`;
  if (external) {
    return (
      <a href={href} onClick={onNavigate} className={className}>
        <Icon className={iconClass} strokeWidth={1.75} />
        {label}
      </a>
    );
  }
  return (
    <Link href={href} onClick={onNavigate} className={className} aria-current={active ? "page" : undefined}>
      <Icon className={iconClass} strokeWidth={1.75} />
      {label}
    </Link>
  );
}
