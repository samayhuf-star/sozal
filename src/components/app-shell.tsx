"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Menu } from "lucide-react";

import { logout } from "@/actions/auth";
import { switchWorkspace } from "@/actions/workspace";
import { PageEnter } from "@/components/page-enter";
import { ThemePicker } from "@/components/theme-picker";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { BrandMark } from "@/components/brand-mark";

const links = [
  { href: "/dashboard", label: "Overview" },
  { href: "/dashboard/compose", label: "Compose" },
  { href: "/dashboard/calendar", label: "Calendar" },
  { href: "/dashboard/accounts", label: "Accounts" },
  { href: "/dashboard/analytics", label: "Analytics" },
  { href: "/dashboard/team", label: "Team" },
  { href: "/dashboard/billing", label: "Billing" },
  { href: "/dashboard/settings", label: "Settings" },
];

export interface ShellMembership {
  id: string;
  name: string;
  role: string;
}

export function AppShell({
  user,
  memberships,
  workspace,
  demo,
  children,
}: {
  user: { email: string; name: string | null; isAdmin: boolean };
  memberships: ShellMembership[];
  workspace: { id: string; name: string; role: string };
  demo: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  return (
    <div className="min-h-screen md:grid md:grid-cols-[240px_1fr]">
      <aside className="hidden border-r border-border md:flex md:flex-col">
        <NavBody pathname={pathname} user={user} memberships={memberships} workspace={workspace} demo={demo} />
      </aside>
      <div className="min-w-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3 md:hidden">
          <BrandMark href="/dashboard" />
          <div className="flex items-center gap-2">
            <ThemePicker compact />
            <ThemeToggle />
            <Sheet open={open} onOpenChange={setOpen}>
              <SheetTrigger asChild>
                <Button variant="outline" size="icon" aria-label="Open navigation">
                  <Menu />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-72">
                <SheetHeader>
                  <SheetTitle>{workspace.name}</SheetTitle>
                </SheetHeader>
                <NavBody pathname={pathname} user={user} memberships={memberships} workspace={workspace} demo={demo} onNavigate={() => setOpen(false)} />
              </SheetContent>
            </Sheet>
          </div>
        </div>
        <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
          <PageEnter>{children}</PageEnter>
        </div>
      </div>
    </div>
  );
}

function NavBody({
  pathname,
  user,
  memberships,
  workspace,
  demo,
  onNavigate,
}: {
  pathname: string;
  user: { email: string; name: string | null; isAdmin: boolean };
  memberships: ShellMembership[];
  workspace: { id: string; name: string; role: string };
  demo: boolean;
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <div className="flex h-full flex-col gap-6 p-4">
      <div className="hidden md:block" onClick={onNavigate}>
        <BrandMark />
      </div>
      <label className="block text-xs text-muted-foreground">
        Brand
        <select
          className="mt-1 w-full rounded-lg border border-input bg-background px-2 py-2 text-sm text-foreground"
          value={workspace.id}
          disabled={pending}
          onChange={(event) => {
            const id = event.target.value;
            startTransition(async () => {
              await switchWorkspace(id);
              router.refresh();
              onNavigate?.();
            });
          }}
        >
          {memberships.map((member) => (
            <option key={member.id} value={member.id}>{member.name}</option>
          ))}
        </select>
      </label>
      <nav className="flex flex-col gap-1">
        {links.map((link) => {
          const active = link.href === "/dashboard" ? pathname === "/dashboard" : pathname.startsWith(link.href);
          return (
            <Link
              key={link.href}
              href={link.href}
              onClick={onNavigate}
              className={`rounded-lg px-3 py-2 text-sm ${active ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"}`}
            >
              {link.label}
            </Link>
          );
        })}
        {user.isAdmin ? (
          <Link href="/admin" onClick={onNavigate} className="rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-muted/60">
            Admin
          </Link>
        ) : null}
      </nav>
      <div className="mt-auto space-y-3">
        {demo ? <p className="text-xs text-muted-foreground">Preview workspace. Posts stay in Sozal and are not sent to the networks.</p> : null}
        <p className="text-xs text-muted-foreground">{user.name ?? user.email}<br />{workspace.role.toLowerCase()}</p>
        <div className="flex items-center gap-2">
          <ThemePicker compact />
          <ThemeToggle />
          <form action={logout}>
            <Button type="submit" variant="outline" size="sm">Log out</Button>
          </form>
        </div>
      </div>
    </div>
  );
}
