import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ThemeToggle } from "@/components/theme-toggle";
import { requireUser, userIsAdmin } from "@/lib/auth";
import { APP_NAME } from "@/lib/brand";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin",
  robots: { index: false, follow: false },
};

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  if (!userIsAdmin(user)) redirect("/dashboard");

  return (
    <div className="min-h-screen">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <p className="text-sm font-semibold">{APP_NAME} admin</p>
          <nav className="flex flex-wrap gap-4 text-sm text-muted-foreground">
            <Link href="/admin">Overview</Link>
            <Link href="/admin/users">Users</Link>
            <Link href="/admin/analytics">Analytics</Link>
            <Link href="/admin/workspaces">Brands</Link>
            <Link href="/admin/settings">Settings</Link>
            <Link href="/admin/integrations">Integrations</Link>
            <Link href="/admin/postforme">Post for Me</Link>
            <Link href="/admin/import">Bulk import</Link>
            <Link href="/admin/tokens">API & Tokens</Link>
            <Link href="/admin/audit">Audit</Link>
            <Link href="/dashboard">App</Link>
            <ThemeToggle />
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-4 py-8">{children}</main>
    </div>
  );
}
