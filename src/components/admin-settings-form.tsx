"use client";

import { useState } from "react";

import { saveSettingsAction } from "@/actions/admin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function AdminSettingsForm({
  appName,
  tagline,
  emailFrom,
  emailPlaceholder,
  trialDays,
  defaultTrialDays,
  signups,
}: {
  appName: string;
  tagline: string;
  emailFrom: string;
  emailPlaceholder: string;
  trialDays: number;
  defaultTrialDays: number;
  signups: boolean;
}) {
  const [message, setMessage] = useState<string | null>(null);

  return (
    <form
      className="max-w-lg space-y-5 rounded-2xl p-5 ring-1 ring-foreground/10"
      action={async (formData) => {
        const result = await saveSettingsAction(formData);
        setMessage(result.ok ? "Settings saved." : result.error);
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="appName">App name</Label>
        <Input id="appName" name="appName" defaultValue={appName} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="tagline">Tagline</Label>
        <Input id="tagline" name="tagline" defaultValue={tagline} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="emailFrom">Email sender</Label>
        <Input id="emailFrom" name="emailFrom" defaultValue={emailFrom} placeholder={emailPlaceholder} />
        <p className="text-xs text-muted-foreground">Used for sign-in codes and invites.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="trialDays">Trial length (days)</Label>
        <Input id="trialDays" name="trialDays" type="number" min={0} max={90} defaultValue={trialDays} />
        <p className="text-xs text-muted-foreground">Not used. Access does not expire. The saved default was {defaultTrialDays} days.</p>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="signupsEnabled" value="true" defaultChecked={signups} className="size-4 rounded border-input" />
        Allow new signups
      </label>
      <Button type="submit">Save settings</Button>
      {message ? <p className="text-sm text-muted-foreground">{message}</p> : null}
    </form>
  );
}
