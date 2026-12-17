"use client";

import { updateProfile, updateWorkspace } from "@/actions/workspace";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { runAction } from "@/lib/action-toast";
import { TIMEZONES } from "@/lib/time";

export function SettingsForm({
  canEdit,
  name,
  timezone,
  autopilotAutoApprove,
  profileName,
  email,
}: {
  canEdit: boolean;
  name: string;
  timezone: string;
  autopilotAutoApprove: boolean;
  profileName: string;
  email: string;
}) {
  return (
    <div className="max-w-lg space-y-10">
      <div>
        <h1 className="text-[28px] font-normal tracking-[-0.02em]">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">Signed in as {email}.</p>
      </div>
      <form
        className="space-y-3"
        action={async (formData) => {
          await runAction(updateProfile(String(formData.get("profile") ?? "")), { success: "Profile saved", error: "Couldn't save profile" });
        }}
      >
        <Label htmlFor="profile">Your name</Label>
        <Input id="profile" name="profile" defaultValue={profileName} />
        <Button type="submit" variant="outline">Save profile</Button>
      </form>
      <form
        className="space-y-3"
        action={async (formData) => {
          await runAction(updateWorkspace(String(formData.get("name") ?? ""), String(formData.get("timezone") ?? ""), formData.get("autopilotAutoApprove") === "on"), {
            success: "Brand saved",
            error: "Couldn't save brand",
          });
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
        <label className="flex items-start gap-2 py-2 text-sm">
          <input id="autopilotAutoApprove" name="autopilotAutoApprove" type="checkbox" defaultChecked={autopilotAutoApprove} disabled={!canEdit} className="mt-1 size-4" />
          <span>Automatically approve dated posts created by Content Autopilot and the API.</span>
        </label>
        {canEdit ? <Button type="submit">Save brand</Button> : <p className="text-sm text-muted-foreground">Only an admin can rename the brand.</p>}
      </form>
    </div>
  );
}
