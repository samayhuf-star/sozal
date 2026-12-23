import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { LoginForm } from "@/components/login-form";
import { getCurrentUser } from "@/lib/auth";
import { env } from "@/lib/env";

export const metadata: Metadata = {
  title: "Log in",
  description: "Sign in to Sozal with a one-time email code.",
  alternates: { canonical: "/login" },
  robots: { index: false, follow: false },
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; suspended?: string }> }) {
  const user = await getCurrentUser();
  const params = await searchParams;
  if (user) redirect(params.next && params.next.startsWith("/") ? params.next : "/dashboard");
  const devHint = process.env.NODE_ENV !== "production" && !env("RESEND_API_KEY");

  return (
    <main id="main" tabIndex={-1} className="relative isolate grid min-h-screen place-items-center overflow-hidden px-6 py-16">
      <div aria-hidden="true" className="bg-hero-gradient pointer-events-none absolute inset-x-0 top-0 -z-10 h-[480px]" />
      <LoginForm nextPath={params.next} devHint={devHint} />
    </main>
  );
}
