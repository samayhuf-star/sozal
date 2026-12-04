"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Link from "next/link";

import { createWorkspace } from "@/actions/workspace";
import { fileToLogoDataUrl } from "@/lib/brand-logo";
import { TIMEZONES } from "@/lib/time";
import { runAction } from "@/lib/action-toast";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function NewBrandDialog({
  open,
  onOpenChange,
  blocked,
  blockMessage,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  blocked?: boolean;
  blockMessage?: string;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [upgrade, setUpgrade] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(formData: FormData) {
    setPending(true);
    setError(null);
    setUpgrade(false);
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
      success: "Brand created and selected",
      error: "Couldn't create brand",
    });
    setPending(false);
    if (!result) return;
    if (!result.ok) {
      setError(result.error);
      if ("upgrade" in result && result.upgrade) setUpgrade(true);
      return;
    }
    onOpenChange(false);
    router.refresh();
    router.push("/dashboard");
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md rounded-2xl">
        <DialogHeader>
          <DialogTitle>New brand</DialogTitle>
          <DialogDescription>
            {blocked
              ? "This plan is at its brand limit."
              : "A brand is one workspace. Accounts, the queue, calendar, library, and analytics stay inside it."}
          </DialogDescription>
        </DialogHeader>
        {blocked ? (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">{blockMessage}</p>
            <DialogFooter>
              <Button asChild>
                <Link href="/dashboard/billing">View plans</Link>
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form action={onSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="new-brand-name">Brand name</Label>
              <Input id="new-brand-name" name="name" required minLength={2} maxLength={80} placeholder="Northwind Studio" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="new-brand-logo">Logo (optional)</Label>
              <Input id="new-brand-logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp,image/gif" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="new-brand-timezone">Timezone</Label>
              <select
                id="new-brand-timezone"
                name="timezone"
                defaultValue="Asia/Kolkata"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                {TIMEZONES.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </select>
            </div>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            {upgrade ? (
              <Button asChild variant="outline" className="w-full">
                <Link href="/dashboard/billing">View plans</Link>
              </Button>
            ) : null}
            <DialogFooter>
              <Button type="submit" disabled={pending}>
                {pending ? "Creating…" : "Create brand"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
