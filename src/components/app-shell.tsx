"use client";

import { TrendingUp } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AtSign, CalendarClock, History, LayoutDashboard, ListChecks, ListTodo, Inbox, Layers, Megaphone, Menu, PlaySquare, Plus, Settings, Sparkles, X } from "lucide-react";
import { AssistantChat } from "@/components/assistant-chat";
import { BrandAvatar } from "@/components/brand-avatar";

import { logout } from "@/actions/auth";
import { AlertBanners } from "@/components/alert-banners";
import { BrandSwitcher } from "@/components/brand-switcher";
import { NotificationBell } from "@/components/notification-bell";
import type { DashboardAlert } from "@/lib/alerts";
import type { NotificationView } from "@/lib/notifications";
import { PageEnter } from "@/components/page-enter";
import { ThemeToggle } from "@/components/theme-toggle";
import { BrandMark } from "@/components/brand-mark";

const links = [
  { href: "/dashboard/today", label: "Dashboard", icon: LayoutDashboard },
  { href: "/dashboard", label: "Publish", icon: Inbox },
  { href: "/dashboard/autopilot", label: "Content Autopilot", icon: Sparkles },
  { href: "/dashboard/tasks", label: "Tasks", icon: ListTodo },
  { href: "/dashboard/history", label: "Post history", icon: History },
  { href: "/dashboard/youtube-schedule", label: "YouTube Schedule", icon: CalendarClock },
  { href: "/dashboard/approvals", label: "Approve 10 days", icon: ListChecks },
  { href: "/dashboard/content-marketing-schedule", label: "Marketing Schedule", icon: Megaphone },
  { href: "/dashboard/accounts", label: "Accounts", icon: AtSign },
  { href: "/dashboard/brands", label: "Brands", icon: Layers },
  { href: "/dashboard/channel", label: "My Channels", icon: PlaySquare },
  { href: "/dashboard/analytics", label: "Analytics", icon: TrendingUp },
  { href: "/dashboard/settings", label: "Settings", icon: Settings },
];

// Extra paths that keep a nav item highlighted. Settings covers every page reached from the Settings hub.
const sections: Record<string, string[]> = {
  "/dashboard": ["/dashboard/calendar", "/dashboard/upcoming", "/dashboard/queue"],
  "/dashboard/analytics": ["/dashboard/stats"],
  "/dashboard/settings": ["/dashboard/compose", "/dashboard/clips", "/dashboard/team", "/dashboard/billing", "/dashboard/notifications"],
};

function inPath(base: string, pathname: string) {
  return pathname === base || pathname.startsWith(`${base}/`);
}

function isActive(href: string, pathname: string) {
  if (href === "/dashboard" && pathname === href) return true;
  if (href === "/dashboard") return (sections[href] ?? []).some((base) => inPath(base, pathname));
  return inPath(href, pathname) || (sections[href] ?? []).some((base) => inPath(base, pathname));
}

/** One YouTube channel in the My Channels submenu. */
export interface ShellChannel {
  key: string;
  kind: "oauth" | "public";
  name: string;
  handle: string | null;
  avatarUrl: string | null;
  brandName: string;
}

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
  channels,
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
  channels: ShellChannel[];
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const brandList = memberships.map((member) => ({ id: member.id, name: member.name, logoUrl: member.logoUrl }));

  const tabs = [
    { href: "/dashboard/today", label: "Dashboard", icon: LayoutDashboard },
    { href: "/dashboard", label: "Publish", icon: Inbox },
    { href: "/dashboard/autopilot", label: "Autopilot", icon: Sparkles },
    { href: "/dashboard/accounts", label: "Accounts", icon: AtSign },
    { href: "/dashboard/analytics", label: "Analytics", icon: TrendingUp },
  ];

  return (
    <div className="min-h-screen overflow-x-clip bg-background md:grid md:grid-cols-[232px_1fr]">
      <aside className="hidden border-r border-sidebar-border bg-sidebar md:sticky md:top-0 md:flex md:h-screen md:flex-col md:overflow-y-auto">
        <NavBody pathname={pathname} user={user} demo={demo} channels={channels} showBrand={all} />
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-border bg-card/95 px-3 py-2 backdrop-blur sm:px-8 md:static md:z-auto md:border-b-0 md:bg-transparent md:py-3 md:backdrop-blur-none">
          <span className="shrink-0 md:hidden">
            <BrandMark href="/dashboard/today" />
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
              <BrandMark href="/dashboard/today" />
              <button type="button" aria-label="Close navigation" onClick={() => setOpen(false)} className="grid size-9 place-items-center rounded-lg text-ink-secondary hover:bg-secondary hover:text-foreground">
                <X className="size-5" />
              </button>
            </div>
            <NavBody pathname={pathname} user={user} demo={demo} channels={channels} showBrand={all} onNavigate={() => setOpen(false)} />
          </div>
        ) : null}
        <div id="main" tabIndex={-1} className="mx-auto w-full max-w-5xl px-4 pt-4 pb-24 outline-none sm:px-8 sm:py-8 md:pb-8">
          <AlertBanners alerts={alerts} />
          <PageEnter>{children}</PageEnter>
        </div>
        <AssistantChat />
        <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t border-border bg-card/95 backdrop-blur px-1 pt-1 pb-[max(0.35rem,env(safe-area-inset-bottom))] md:hidden">
          {tabs.map((tab) => {
            const active = isActive(tab.href, pathname);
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
  channels,
  showBrand,
  onNavigate,
}: {
  pathname: string;
  user: { email: string; name: string | null; isAdmin: boolean };
  demo: boolean;
  channels: ShellChannel[];
  showBrand: boolean;
  onNavigate?: () => void;
}) {

  return (
    <div className="flex h-full flex-col px-3 py-5">
      <div className="hidden px-2 pb-5 md:block" onClick={onNavigate}>
        <BrandMark href="/dashboard/today" />
      </div>
      <nav className="mt-1 flex flex-col gap-0.5">
        {links.map((link) => (
          <div key={link.href}>
            <NavLink {...link} pathname={pathname} onNavigate={onNavigate} />
            {link.href === "/dashboard/channel" ? (
              <Suspense fallback={null}>
                <ChannelSubmenu pathname={pathname} channels={channels} showBrand={showBrand} onNavigate={onNavigate} />
              </Suspense>
            ) : null}
          </div>
        ))}
        {user.isAdmin ? (
          <Link href="/admin" onClick={onNavigate} className="mt-3 rounded-lg px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground">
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
  pathname,
  onNavigate,
}: {
  href: string;
  label: string;
  icon: typeof Inbox;
  pathname: string;
  onNavigate?: () => void;
}) {
  const active = isActive(href, pathname);
  const className = `relative flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition-colors ${active ? "bg-sidebar-accent text-sidebar-accent-foreground before:absolute before:top-1.5 before:bottom-1.5 before:-left-3 before:w-[3px] before:rounded-r-full before:bg-primary" : "text-ink-secondary hover:bg-secondary hover:text-foreground"}`;
  const iconClass = `size-4 ${active ? "text-primary" : "text-muted-foreground"}`;
  return (
    <Link href={href} onClick={onNavigate} className={className} aria-current={active ? "page" : undefined}>
      <Icon className={iconClass} strokeWidth={1.75} />
      {label}
    </Link>
  );
}

/** Every added YouTube channel under My Channels, plus a compact "+ Add channel" link. */
function ChannelSubmenu({ pathname, channels, showBrand, onNavigate }: { pathname: string; channels: ShellChannel[]; showBrand: boolean; onNavigate?: () => void }) {
  const params = useSearchParams();
  const onPage = pathname === "/dashboard/channel";
  const selected = onPage ? params.get("channel") : null;
  const adding = onPage && params.get("add") === "1";
  // With no channel picked the page shows the first one.
  const activeKey = selected && channels.some((channel) => channel.key === selected) ? selected : channels[0]?.key ?? null;
  return (
    <ul aria-label="Your YouTube channels" className="mt-0.5 mb-1 ml-[18px] flex flex-col gap-0.5 border-l border-sidebar-border pl-2">
      {channels.map((channel) => {
        const active = onPage && !adding && channel.key === activeKey;
        return (
          <li key={channel.key}>
            <Link
              href={`/dashboard/channel?channel=${encodeURIComponent(channel.key)}`}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              title={`${channel.name}${channel.handle ? ` (${channel.handle})` : ""}${showBrand ? ` · ${channel.brandName}` : ""}${channel.kind === "public" ? " · public sync" : ""}`}
              className={`flex items-center gap-2 rounded-md px-1.5 py-1 text-xs font-medium transition-colors ${active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-ink-secondary hover:bg-secondary hover:text-foreground"}`}
            >
              <BrandAvatar name={channel.name} logoUrl={channel.avatarUrl} size="xs" />
              <span className="min-w-0 flex-1 truncate">{channel.name}</span>
            </Link>
          </li>
        );
      })}
      <li>
        <Link
          href="/dashboard/channel?add=1"
          onClick={onNavigate}
          className={`flex items-center gap-2 rounded-md px-1.5 py-1 text-xs font-medium transition-colors ${adding ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-primary hover:bg-secondary"}`}
        >
          <Plus className="size-3.5 shrink-0" strokeWidth={2} aria-hidden />
          Add channel
        </Link>
      </li>
    </ul>
  );
}
