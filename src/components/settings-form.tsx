"use client";

import { useEffect, useState } from "react";

import { updateProfile, updateWorkspace } from "@/actions/workspace";
import { ThemePicker } from "@/components/theme-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MASCOT_KEY, setMascotEnabled } from "@/lib/mascot";
import { TIMEZONES } from "@/lib/time";

export function SettingsForm({
  canEdit,
  name,
  timezone,
  profileName,
  email,
}: {
  canEdit: boolean;
  name: string;
  timezone: string;
  profileName: string;
  email: string;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [pip, setPip] = useState(true);

  useEffect(() => {
    setPip(localStorage.getItem(MASCOT_KEY) !== "off");
  }, []);

  return (
    <div className="max-w-lg space-y-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">Signed in as {email}.</p>
      </div>
      <section className="space-y-3">
        <h2 className="text-sm font-medium">Appearance</h2>
        <ThemePicker />
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={pip}
            onChange={(event) => {
              const next = event.target.checked;
              setPip(next);
              setMascotEnabled(next);
            }}
          />
          Show Pip, the fox. Pip shrinks on a tablet and stays off phone-width screens.
        </label>
      </section>
      <form
        className="space-y-3"
        action={async (formData) => {
          const result = await updateProfile(String(formData.get("profile") ?? ""));
          setMessage(result.ok ? "Profile saved." : result.error);
        }}
      >
        <Label htmlFor="profile">Your name</Label>
        <Input id="profile" name="profile" defaultValue={profileName} />
        <Button type="submit" variant="outline">Save profile</Button>
      </form>
      <form
        className="space-y-3"
        action={async (formData) => {
          const result = await updateWorkspace(String(formData.get("name") ?? ""), String(formData.get("timezone") ?? ""));
          setMessage(result.ok ? "Brand saved." : result.error);
        }}
      >
        <Label htmlFor="name">Brand name</Label>
        <Input id="name" name="name" defaultValue={name} disabled={!canEdit} />
        <Label htmlFor="timezone">Timezone</Label>
        <select id="timezone" name="timezone" defaultValue={timezone} disabled={!canEdit} className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm">
          {TIMEZONES.map((zone) => (
            <option key={zone} value={zone}>{zone}</option>
          ))}
        </select>
        {canEdit ? <Button type="submit">Save brand</Button> : <p className="text-sm text-muted-foreground">Only an admin can rename the brand.</p>}
      </form>
      {message ? <p className="text-sm">{message}</p> : null}
    </div>
  );
}
