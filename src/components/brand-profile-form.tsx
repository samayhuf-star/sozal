"use client";

import { updateBrandProfile } from "@/actions/brand-profile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BRAND_TYPES, BRAND_TYPE_LABELS } from "@/lib/autopilot/brand-plan";
import { runAction } from "@/lib/action-toast";

export type BrandProfileValues = {
  brandType: string | null;
  inferredType: string;
  primaryUrl: string | null;
  appStoreUrl: string | null;
  playStoreUrl: string | null;
  youtubeChannelUrl: string | null;
  mainVideoUrl: string | null;
  courseUrl: string | null;
  bookingUrl: string | null;
  brandHashtags: string[];
  tagline: string | null;
  valueProps: string | null;
};

const URL_FIELDS: [keyof BrandProfileValues, string][] = [
  ["primaryUrl", "Website"],
  ["appStoreUrl", "App Store link"],
  ["playStoreUrl", "Google Play link"],
  ["youtubeChannelUrl", "YouTube channel link"],
  ["mainVideoUrl", "Main video link"],
  ["courseUrl", "Course link"],
  ["bookingUrl", "Booking link"],
];

/** Optional facts that make Autopilot posts specific: what the brand is, where posts should link, its hashtags. */
export function BrandProfileForm({ workspaceId, canEdit, values }: { workspaceId: string; canEdit: boolean; values: BrandProfileValues }) {
  return (
    <form
      className="space-y-3"
      action={async (formData) => {
        const input: Record<string, string> = {};
        for (const [key, value] of formData.entries()) input[key] = String(value);
        await runAction(updateBrandProfile(workspaceId, input), { success: "Brand profile saved", error: "Couldn't save the brand profile" });
      }}
    >
      <h2 className="text-lg font-medium">Brand profile</h2>
      <p className="text-sm text-muted-foreground">Optional. Content Autopilot uses these to choose what to post and which link to add. Leave the type empty and it is guessed from your links and accounts.</p>
      <Label htmlFor="brandType">Type</Label>
      <select id="brandType" name="brandType" defaultValue={values.brandType ?? ""} disabled={!canEdit} className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm">
        <option value="">Guess it (currently: {BRAND_TYPE_LABELS[values.inferredType as keyof typeof BRAND_TYPE_LABELS] ?? values.inferredType})</option>
        {BRAND_TYPES.map((type) => (
          <option key={type} value={type}>{BRAND_TYPE_LABELS[type]}</option>
        ))}
      </select>
      {URL_FIELDS.map(([key, label]) => (
        <div key={key} className="space-y-1">
          <Label htmlFor={key}>{label}</Label>
          <Input id={key} name={key} type="url" defaultValue={(values[key] as string | null) ?? ""} disabled={!canEdit} placeholder="https://" />
        </div>
      ))}
      <Label htmlFor="brandHashtags">Brand hashtags</Label>
      <Input id="brandHashtags" name="brandHashtags" defaultValue={values.brandHashtags.map((tag) => `#${tag}`).join(" ")} disabled={!canEdit} placeholder="#KlenzerApps #StorageCleaner" />
      <Label htmlFor="tagline">Tagline</Label>
      <Input id="tagline" name="tagline" defaultValue={values.tagline ?? ""} disabled={!canEdit} maxLength={120} />
      <Label htmlFor="valueProps">What it offers (one concrete benefit per line)</Label>
      <textarea id="valueProps" name="valueProps" defaultValue={values.valueProps ?? ""} disabled={!canEdit} rows={4} maxLength={1500} className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm" />
      {canEdit ? <Button type="submit">Save brand profile</Button> : null}
    </form>
  );
}
