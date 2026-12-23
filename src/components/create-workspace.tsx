"use client";

import { useState } from "react";

import { createWorkspace } from "@/actions/workspace";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { runAction } from "@/lib/action-toast";
import { fileToLogoDataUrl } from "@/lib/brand-logo";
import { TIMEZONES } from "@/lib/time";

export function CreateWorkspace() {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(formData: FormData) {
    setPending(true);
    setError(null);
    let logo: string | null = null;
    const file = formData.get("logo");
    if (file instanceof File && file.size > 0) {
      try {
        logo = await fileToLogoDataUrl(file);
      } catch (err) {
        setPending(false);
        setError(err instanceof Error ? err.message : "Could not read that logo.");
        return;
      }
    }
    const result = await runAction(createWorkspace(String(formData.get("name") ?? ""), String(formData.get("timezone") ?? ""), logo), {
      loading: "Creating brand…",
      success: "Brand created",
      error: "Couldn't create brand",
    });
    setPending(false);
    if (result && !result.ok) setError(result.error);
  }

  return (
    <main id="main" tabIndex={-1} className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6">
      <h1 className="text-3xl font-semibold tracking-[-0.02em]">Name the brand</h1>
      <p className="mt-2 text-sm text-muted-foreground">A workspace is one brand. Accounts, the queue, and the calendar stay inside it.</p>
      <form action={onSubmit} className="mt-8 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="name">Brand name</Label>
          <Input id="name" name="name" required placeholder="Northwind Studio" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="logo">Logo (optional)</Label>
          <Input id="logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp,image/gif" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="timezone">Timezone</Label>
          <select id="timezone" name="timezone" className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm" defaultValue="Asia/Kolkata">
            {TIMEZONES.map((zone) => (
              <option key={zone} value={zone}>{zone}</option>
            ))}
          </select>
        </div>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create brand"}</Button>
      </form>
    </main>
  );
}
