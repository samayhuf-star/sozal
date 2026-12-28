"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { adminPasswordLogin, logout, requestOtp, verifyOtp } from "@/actions/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { APP_NAME } from "@/lib/brand";
import { cueMascot } from "@/lib/mascot";
import { cooldownRemaining, isRedirectError, isStaleActionError, RESEND_COOLDOWN_SECONDS, STALE_APP_MESSAGE } from "@/lib/login-errors";

function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4">
      <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.66-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.09 3.57-5.16 3.57-8.81z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.29v3.1A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.29 14.29A7.2 7.2 0 0 1 4.91 12c0-.8.14-1.57.38-2.29v-3.1H1.29a12 12 0 0 0 0 10.78l4-3.1z" />
      <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.6 4.58 1.79l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.61l4 3.1C6.23 6.88 8.88 4.77 12 4.77z" />
    </svg>
  );
}

export function LoginForm({ nextPath, devHint, admin = false, googleEnabled, googleError }: { nextPath?: string; devHint: boolean; admin?: boolean; googleEnabled?: boolean; googleError?: string | null }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [notAdmin, setNotAdmin] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const lastSentAt = useRef(0);
  const [useCode, setUseCode] = useState(!admin);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    const id = window.setTimeout(() => cueMascot("excited", 2800), 400);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setInterval(() => {
      setCooldown(cooldownRemaining(lastSentAt.current, Date.now()));
    }, 500);
    return () => window.clearInterval(id);
  }, [cooldown]);

  // A stale Server Action (right after a deploy) or a dropped network: reload cleanly.
  function handleActionFailure(err: unknown) {
    if (isStaleActionError(err)) {
      setError(STALE_APP_MESSAGE);
      window.setTimeout(() => window.location.reload(), 1500);
    } else {
      setError("Something went wrong. Please try again.");
    }
  }

  async function sendCode(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const result = await requestOtp(email);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      lastSentAt.current = Date.now();
      setCooldown(RESEND_COOLDOWN_SECONDS);
      setStep("code");
    } catch (err) {
      handleActionFailure(err);
    } finally {
      setPending(false);
    }
  }

  async function resendCode() {
    if (pending || cooldown > 0) return;
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const result = await requestOtp(email);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      lastSentAt.current = Date.now();
      setCooldown(RESEND_COOLDOWN_SECONDS);
      setNotice("Code sent again");
    } catch (err) {
      handleActionFailure(err);
    } finally {
      setPending(false);
    }
  }

  async function checkCode(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const result = await verifyOtp(email, code, nextPath, admin);
      if (result && !result.ok) {
        setPending(false);
        setError(result.error);
        if ("notAdmin" in result && result.notAdmin) setNotAdmin(true);
      }
    } catch (err) {
      // A successful sign-in redirects by throwing NEXT_REDIRECT. The router already follows it, so
      // stop here: rethrowing from an event handler only logs an unhandled promise rejection.
      if (isRedirectError(err)) return;
      setPending(false);
      handleActionFailure(err);
    }
  }

  async function signInWithPassword(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const result = await adminPasswordLogin({ email, password });
      if (result && !result.ok) {
        setPending(false);
        setError(result.error);
      }
    } catch (err) {
      // A successful sign-in redirects by throwing NEXT_REDIRECT. The router already follows it, so
      // stop here: rethrowing from an event handler only logs an unhandled promise rejection.
      if (isRedirectError(err)) return;
      setPending(false);
      handleActionFailure(err);
    }
  }

  const passwordMode = admin && !useCode;

  return (
    <div className="relative w-full max-w-[420px] overflow-hidden rounded-2xl border border-border bg-card px-6 pt-9 pb-7 shadow-[0_15px_35px_rgba(10,37,64,0.08),0_5px_15px_rgba(10,37,64,0.06)] sm:px-9">
      <span aria-hidden="true" className="bg-accent-bar absolute inset-x-0 top-0 h-1" />
      <p className="text-sm font-semibold text-primary">{APP_NAME}</p>
      <h1 className="mt-3 text-[28px] leading-tight font-semibold tracking-[-0.02em]">{admin ? "Admin sign in" : "Sign in with email"}</h1>
      {!admin && googleEnabled !== undefined ? (
        <div className="mt-6 space-y-3">
          {googleError ? <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-ink">{googleError}</p> : null}
          {googleEnabled ? (
            <Button asChild variant="outline" size="lg" className="w-full">
              <a href={`/api/auth/google/start${nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//") ? `?next=${encodeURIComponent(nextPath)}` : ""}`}>
                <GoogleMark />
                Continue with Google
              </a>
            </Button>
          ) : (
            <Button type="button" variant="outline" size="lg" className="w-full" disabled aria-describedby="google-signin-status">
              <GoogleMark />
              Continue with Google
            </Button>
          )}
          {!googleEnabled ? <p id="google-signin-status" className="text-center text-xs text-muted-foreground">Google sign-in is not set up yet. Use the email code.</p> : null}
          <div className="flex items-center gap-3 text-xs uppercase tracking-wide text-muted-foreground" aria-hidden="true">
            <span className="h-px flex-1 bg-border" />
            or
            <span className="h-px flex-1 bg-border" />
          </div>
        </div>
      ) : null}
      <p className="mt-2 text-sm leading-6 text-ink-secondary">{passwordMode ? "Admin accounts only." : `${admin ? "Admin accounts only. " : ""}We email a 6-digit code. It expires in 10 minutes. There is no password.`}</p>
      {notAdmin ? (
        <div className="mt-7 space-y-4">
          <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-ink">{error}</p>
          <Button asChild size="lg" className="w-full"><Link href="/dashboard/today">Go to dashboard</Link></Button>
          <form action={logout}><Button type="submit" variant="outline" size="lg" className="w-full">Sign out</Button></form>
        </div>
      ) : passwordMode ? (
        <form onSubmit={signInWithPassword} className="mt-7 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="admin-email">Email</Label>
            <Input id="admin-email" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="admin-password">Password</Label>
            <div className="relative">
              <Input id="admin-password" type={showPassword ? "text" : "password"} autoComplete="current-password" required className="pr-16" value={password} onChange={(event) => setPassword(event.target.value)} />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                className="absolute inset-y-0 right-3 text-sm font-medium text-brand-700 underline-offset-4 hover:underline"
                onClick={() => setShowPassword((value) => !value)}
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
          </div>
          {error ? <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-ink">{error}</p> : null}
          <Button type="submit" size="lg" className="w-full" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</Button>
          <button type="button" className="text-sm font-medium text-brand-700 underline-offset-4 hover:underline" onClick={() => { setUseCode(true); setError(null); }}>Use 6-digit email code instead</button>
        </form>
      ) : step === "email" ? (
        <form onSubmit={sendCode} className="mt-7 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </div>
          {error ? <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-ink">{error}</p> : null}
          <Button type="submit" size="lg" className="w-full" disabled={pending}>{pending ? "Sending…" : "Send code"}</Button>
          {admin ? <button type="button" className="text-sm font-medium text-brand-700 underline-offset-4 hover:underline" onClick={() => { setUseCode(false); setError(null); }}>Use email and password instead</button> : null}
        </form>
      ) : (
        <form onSubmit={checkCode} className="mt-7 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="code">Code for {email}</Label>
            <Input
              id="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={6}
              required
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          </div>
          {devHint ? <p className="text-sm text-muted-foreground">This preview does not send email. The sign-in code is written to the server log.</p> : null}
          <p className="text-sm text-muted-foreground">Can&apos;t see the code? Check Gmail&apos;s Updates tab or Spam (from hello@sozal.pro).</p>
          {error ? <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-ink">{error}</p> : null}
          {notice ? <p role="status" className="text-sm text-success-ink">{notice}</p> : null}
          <Button type="submit" size="lg" className="w-full" disabled={pending}>{pending ? "Checking…" : "Continue"}</Button>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <button type="button" className="text-sm font-medium text-brand-700 underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:opacity-60 disabled:no-underline" disabled={pending || cooldown > 0} onClick={resendCode}>
              {cooldown > 0 ? `Resend code (${cooldown}s)` : "Resend code"}
            </button>
            <button type="button" className="text-sm font-medium text-brand-700 underline-offset-4 hover:underline" onClick={() => { setStep("email"); setError(null); setNotice(null); }}>Use a different email</button>
          </div>
        </form>
      )}
      {!admin ? (
        <div className="mt-6 border-t border-border pt-5">
          <Button asChild variant="outline" size="lg" className="w-full">
            <Link href="/admin/login">Admin login</Link>
          </Button>
        </div>
      ) : (
        <p className="mt-6 text-sm text-muted-foreground">
          Not an admin? <Link href="/login" className="font-medium text-brand-700 underline-offset-4 hover:underline">Back to normal sign in</Link>
        </p>
      )}
    </div>
  );
}
