"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { AtSign, BarChart3, Bookmark, Building2, CalendarDays, CreditCard, History, Inbox, Menu, Users, Video, X } from "lucide-react";

import { logout } from "@/actions/auth";
import { BrandTabs } from "@/components/brand-tabs";
import { PageEnter } from "@/components/page-enter";
import { ThemeToggle } from "@/components/theme-toggle";
import { BrandMark } from "@/components/brand-mark";

const top = [
  { href: "/dashboard/settings", label: "Business Profile", icon: Building2 },
  { href: "/dashboard/compose", label: "Library", icon: Bookmark },
];

const publish = [
  { href: "/dashboard", label: "Queue", icon: Inbox },
  { href: "/dashboard/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/dashboard/upcoming", label: "Next 30 days", icon: CalendarDays },
  { href: "/dashboard/history", label: "Post history", icon: History },
  { href: "/dashboard/accounts", label: "Accounts", icon: AtSign },
  { href: "/dashboard/analytics", label: "Analytics", icon: BarChart3 },
  // Separate app served under the same domain: full page load, not client routing.
  { href: "/youtube", label: "YouTube", icon: Video, external: true },
  { href: "/dashboard/team", label: "Team", icon: Users },
  { href: "/dashboard/billing", label: "Billing", icon: CreditCard },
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
  children,
}: {
  user: { email: string; name: string | null; isAdmin: boolean };
  memberships: ShellMembership[];
  workspace: { id: string; name: string; role: string; logoUrl?: string | null };
  all: boolean;
  demo: boolean;
  canCreateBrand: boolean;
  brandLimitMessage: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const tabs = [
    { href: "/dashboard", label: "Queue", icon: Inbox },
    { href: "/dashboard/calendar", label: "Calendar", icon: CalendarDays },
    { href: "/dashboard/compose", label: "New", icon: Bookmark },
    { href: "/dashboard/accounts", label: "Accounts", icon: AtSign },
  ];

  return (
    <div className="min-h-screen overflow-x-clip bg-background md:grid md:grid-cols-[232px_1fr]">
      <aside className="hidden border-r border-border md:flex md:flex-col">
        <NavBody pathname={pathname} user={user} demo={demo} />
      </aside>
      <div className="min-w-0">
        <div className="flex items-center justify-between px-4 py-3 md:hidden">
          <BrandMark href="/dashboard" />
          <button type="button" className="grid size-9 place-items-center" aria-label="Open navigation" onClick={() => setOpen(true)}>
            <Menu className="size-5" />
          </button>
        </div>
        {open ? (
          <div className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-background md:hidden">
            <div className="flex items-center justify-between px-4 py-3">
              <BrandMark href="/dashboard" />
              <button type="button" aria-label="Close navigation" onClick={() => setOpen(false)} className="grid size-9 place-items-center">
                <X className="size-5" />
              </button>
            </div>
            <NavBody pathname={pathname} user={user} demo={demo} onNavigate={() => setOpen(false)} />
          </div>
        ) : null}
        <BrandTabs
          brands={memberships.map((member) => ({ id: member.id, name: member.name, logoUrl: member.logoUrl }))}
          currentId={workspace.id}
          all={all}
          canCreate={canCreateBrand}
          limitMessage={brandLimitMessage}
        />
        <div className="mx-auto w-full max-w-5xl px-4 pt-4 pb-24 sm:px-8 sm:py-8 md:pb-8">
          <PageEnter>{children}</PageEnter>
        </div>
        <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-background px-1 pt-1 pb-[max(0.35rem,env(safe-area-inset-bottom))] md:hidden">
          {tabs.map((tab) => {
            const active = tab.href === "/dashboard" ? pathname === "/dashboard" : pathname.startsWith(tab.href);
            return (
              <Link key={tab.href} href={tab.href} className={`flex flex-col items-center gap-0.5 rounded-xl px-1 py-1.5 text-[10px] font-medium ${active ? "text-foreground" : "text-muted-foreground"}`}>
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
        <p className="mt-5 mb-1 px-2.5 text-[13px] text-muted-foreground">Publish</p>
        {publish.map((link) => (
          <NavLink key={link.href} {...link} pathname={pathname} onNavigate={onNavigate} />
        ))}
        {user.isAdmin ? (
          <Link href="/admin" onClick={onNavigate} className="rounded-xl px-2.5 py-2 text-[13px] font-medium text-muted-foreground hover:bg-secondary">
            Admin
          </Link>
        ) : null}
      </nav>
      <div className="mt-auto space-y-3 px-2 pt-6">
        {demo ? <p className="text-xs leading-5 text-muted-foreground">Preview workspace. Posts stay in Sozal and are not sent to the networks.</p> : null}
        <p className="text-xs text-muted-foreground">{user.name ?? user.email}</p>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <form action={logout}>
            <button type="submit" className="h-8 rounded-full px-3 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground">Log out</button>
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
  const active = href === "/dashboard" ? pathname === "/dashboard" : pathname.startsWith(href);
  const className = `flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] font-medium ${active ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/70 hover:text-foreground"}`;
  if (external) {
    return (
      <a href={href} onClick={onNavigate} className={className}>
        <Icon className="size-4" strokeWidth={1.75} />
        {label}
      </a>
    );
  }
  return (
    <Link
      href={href}
      onClick={onNavigate}
      className={`flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] font-medium ${active ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/70 hover:text-foreground"}`}
    >
      <Icon className="size-4" strokeWidth={1.75} />
      {label}
    </Link>
  );
}
