"use client";

import { useEffect, useState } from "react";

import { requestOtp, verifyOtp } from "@/actions/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { APP_NAME } from "@/lib/brand";
import { cueMascot } from "@/lib/mascot";

export function LoginForm({ nextPath, devHint }: { nextPath?: string; devHint: boolean }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const id = window.setTimeout(() => cueMascot("excited", 2800), 400);
    return () => window.clearTimeout(id);
  }, []);

  async function sendCode(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const result = await requestOtp(email);
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setStep("code");
  }

  async function checkCode(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const result = await verifyOtp(email, code, nextPath);
    if (result && !result.ok) {
      setPending(false);
      setError(result.error);
    }
  }

  return (
    <div className="relative w-full max-w-[420px] overflow-hidden rounded-2xl border border-border bg-card px-6 pt-9 pb-7 shadow-[0_15px_35px_rgba(10,37,64,0.08),0_5px_15px_rgba(10,37,64,0.06)] sm:px-9">
      <span aria-hidden="true" className="bg-accent-bar absolute inset-x-0 top-0 h-1" />
      <p className="text-sm font-semibold text-primary">{APP_NAME}</p>
      <h1 className="mt-3 text-[28px] leading-tight font-semibold tracking-[-0.02em]">Sign in with email</h1>
      <p className="mt-2 text-sm leading-6 text-ink-secondary">We email a 6-digit code. It expires in 10 minutes. There is no password.</p>
      {step === "email" ? (
        <form onSubmit={sendCode} className="mt-7 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </div>
          {error ? <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-ink">{error}</p> : null}
          <Button type="submit" size="lg" className="w-full" disabled={pending}>{pending ? "Sending…" : "Send code"}</Button>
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
          {error ? <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-ink">{error}</p> : null}
          <Button type="submit" size="lg" className="w-full" disabled={pending}>{pending ? "Checking…" : "Continue"}</Button>
          <button type="button" className="text-sm font-medium text-brand-700 underline-offset-4 hover:underline" onClick={() => setStep("email")}>Use a different email</button>
        </form>
      )}
    </div>
  );
}
