"use client";

import { Link2, Loader2, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { connectAccount } from "@/actions/accounts";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** Add another YouTube channel: connect with Google (same or another email), or quick-add by @handle / link. */
export function AddChannelDialog({
  open,
  onOpenChange,
  workspaceId,
  brandName,
  canManage,
  upgradeName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string | null;
  brandName: string | null;
  canManage: boolean;
  /** Set when upgrading a public-sync channel to a Google connection. */
  upgradeName?: string | null;
}) {
  const router = useRouter();
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState<"google" | "quick" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function connectGoogle() {
    setBusy("google");
    setError(null);
    try {
      const result = await connectAccount({ platform: "YOUTUBE", addAnother: true, workspaceId: workspaceId ?? undefined, returnTo: "channel" });
      if (!result.ok) {
        setError(("error" in result && result.error) || "Google sign-in did not open. Try again.");
        return;
      }
      if ("url" in result && result.url) {
        window.open(result.url, "_self");
        return;
      }
      setError("Google sign-in did not open. Try again.");
    } catch {
      setError("Google sign-in did not open. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function quickAdd(event: React.FormEvent) {
    event.preventDefault();
    if (!input.trim()) {
      setError("Enter a YouTube @handle or channel link.");
      return;
    }
    setBusy("quick");
    setError(null);
    try {
      const response = await fetch("/api/channel/add", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input, workspaceId }),
      });
      const body = (await response.json().catch(() => null)) as { ok?: boolean; channel?: { key: string; name: string }; alreadyAdded?: boolean; error?: { message?: string } } | null;
      if (!response.ok || !body?.channel) {
        setError(body?.error?.message ?? "Could not add that channel. Try again.");
        return;
      }
      toast.success(body.alreadyAdded ? `${body.channel.name} is already in My Channels.` : `${body.channel.name} added with public sync.`);
      setInput("");
      onOpenChange(false);
      router.push(`/dashboard/channel?channel=${encodeURIComponent(body.channel.key)}`);
      router.refresh();
    } catch {
      setError("Could not add that channel. Try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      <DialogContent className="max-w-lg rounded-2xl sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{upgradeName ? `Connect ${upgradeName} with Google` : "Add a YouTube channel"}</DialogTitle>
          <DialogDescription>
            {brandName ? `It is added to ${brandName}. ` : ""}Your other channels stay exactly as they are, and nothing is changed on YouTube.
          </DialogDescription>
        </DialogHeader>
        {!canManage ? <p role="alert" className="rounded-lg border border-border bg-secondary p-3 text-xs text-ink-secondary">Only a brand admin can add or remove channels.</p> : null}

        <section className="space-y-2 rounded-xl border border-border p-3">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground"><ShieldCheck className="size-4 text-primary" aria-hidden />Connect with Google <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">Recommended</span></h3>
          <p className="text-xs leading-5 text-ink-secondary">
            Full stats, private and unlisted videos, playlists and scheduling. Google shows its account picker every time: choose another channel under the <strong>same Google email</strong> (Brand Accounts show up after you pick the email), or sign in with a <strong>different email</strong>. Your current channel is never replaced.
          </p>
          <button type="button" onClick={() => void connectGoogle()} disabled={busy !== null || !canManage} className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-60">
            {busy === "google" ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null}Connect with Google
          </button>
        </section>

        <form onSubmit={quickAdd} className="space-y-2 rounded-xl border border-border p-3">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground"><Link2 className="size-4 text-ink-secondary" aria-hidden />Quick add by handle or link <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-medium text-ink-secondary">Public sync</span></h3>
          <p className="text-xs leading-5 text-ink-secondary">
            Paste <code>@handle</code> or a channel link (<code>youtube.com/@handle</code>, <code>youtube.com/channel/UC…</code>). Works for any public channel, from any email, with no sign-in. You get public videos, Shorts, views and playlists. Likes, comments, private/unlisted videos and Studio need Google: you can upgrade this channel to Google any time.
          </p>
          <div className="flex gap-2">
            <input value={input} onChange={(event) => setInput(event.target.value)} placeholder="@handle or youtube.com/channel/UC…" aria-label="YouTube handle or channel link" maxLength={300} disabled={busy !== null || !canManage} className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-primary" />
            <button type="submit" disabled={busy !== null || !canManage} className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary disabled:opacity-60">
              {busy === "quick" ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null}Add channel
            </button>
          </div>
        </form>
        {error ? <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft p-2.5 text-xs text-danger-ink">{error}</p> : null}
      </DialogContent>
    </Dialog>
  );
}
