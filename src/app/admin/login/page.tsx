import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { logout } from "@/actions/auth";
import { LoginForm } from "@/components/login-form";
import { Button } from "@/components/ui/button";
import { getCurrentUser, userIsAdmin } from "@/lib/auth";
import { APP_NAME } from "@/lib/brand";
import { env } from "@/lib/env";
import { NOT_ADMIN_MESSAGE } from "@/lib/login-errors";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin sign in",
  robots: { index: false, follow: false },
};

// Deliberately outside the (panel) route group so the admin guard layout does not wrap it.
export default async function AdminLoginPage() {
  const user = await getCurrentUser();
  if (user && userIsAdmin(user)) redirect("/admin");
  const devHint = process.env.NODE_ENV !== "production" && !env("RESEND_API_KEY");

  return (
    <main id="main" tabIndex={-1} className="relative isolate grid min-h-screen place-items-center overflow-hidden px-6 py-16">
      <div aria-hidden="true" className="bg-hero-gradient pointer-events-none absolute inset-x-0 top-0 -z-10 h-[480px]" />
      {user ? (
        <div className="relative w-full max-w-[420px] overflow-hidden rounded-2xl border border-border bg-card px-6 pt-9 pb-7 sm:px-9">
          <span aria-hidden="true" className="bg-accent-bar absolute inset-x-0 top-0 h-1" />
          <p className="text-sm font-semibold text-primary">{APP_NAME}</p>
          <h1 className="mt-3 text-[28px] leading-tight font-semibold tracking-[-0.02em]">Admin sign in</h1>
          <p role="alert" className="mt-5 rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-ink">{NOT_ADMIN_MESSAGE}</p>
          <div className="mt-5 space-y-3">
            <Button asChild size="lg" className="w-full"><Link href="/dashboard">Go to dashboard</Link></Button>
            <form action={logout}><Button type="submit" variant="outline" size="lg" className="w-full">Sign out</Button></form>
          </div>
        </div>
      ) : (
        <LoginForm admin devHint={devHint} />
      )}
    </main>
  );
}
