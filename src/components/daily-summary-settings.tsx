"use client";

import { useState, useTransition } from "react";

import { saveDailySummaryAction, sendDailySummaryTestAction } from "@/actions/admin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Notice = { ok: boolean; text: string } | null;

export function DailySummarySettings({ enabled, recipient, sendTime }: { enabled: boolean; recipient: string; sendTime: string }) {
  const [on, setOn] = useState(enabled);
  const [email, setEmail] = useState(recipient);
  const [notice, setNotice] = useState<Notice>(null);
  const [pending, start] = useTransition();

  function run(action: () => Promise<{ ok: boolean; error?: string; message?: string }>, fallback: string) {
    setNotice(null);
    start(async () => {
      try {
        const r = await action();
        setNotice(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error ?? fallback });
      } catch (error) {
        setNotice({ ok: false, text: error instanceof Error ? error.message : fallback });
      }
    });
  }

  return (
    <section className="max-w-lg space-y-5 rounded-xl border border-border bg-card p-5 shadow-card">
      <div>
        <h2 className="text-base font-semibold">Daily posting summary email</h2>
        <p className="text-xs text-muted-foreground">Last 24 hours of posting across all brands, plus the next 24 hours of scheduled posts.</p>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="size-4 rounded border-input" />
        Daily posting summary email
      </label>
      <div className="space-y-2">
        <Label htmlFor="dailySummaryRecipient">Recipient email</Label>
        <Input id="dailySummaryRecipient" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <p className="text-sm">
        Send time: <strong>{sendTime}</strong> every day
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={pending} onClick={() => run(() => saveDailySummaryAction({ enabled: on, recipient: email }), "Couldn't save.")}>
          Save
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={() => run(() => sendDailySummaryTestAction({ recipient: email }), "Couldn't send.")}>
          {pending ? "Working…" : "Send Test Email Now"}
        </Button>
      </div>
      {notice ? (
        <p role="status" className={notice.ok ? "text-sm text-green-700" : "text-sm text-red-600"}>
          {notice.text}
        </p>
      ) : null}
    </section>
  );
}
