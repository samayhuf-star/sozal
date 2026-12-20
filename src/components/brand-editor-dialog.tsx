"use client";

import { Check, ImageUp, Loader2, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { connectAccount, disconnectAccount, reconnectAccount } from "@/actions/accounts";
import { switchWorkspace } from "@/actions/workspace";
import { BrandAvatar } from "@/components/brand-avatar";
import { NetworkMark } from "@/components/network-mark";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BRAND_DESCRIPTION_MAX } from "@/lib/brand-edit";
import { imageFileToLogoDataUrl } from "@/lib/brand-logo";
import { PLATFORMS, type PlatformId } from "@/lib/platforms";
import { TIMEZONES } from "@/lib/time";

export interface EditorAccount {
  id: string;
  platform: string;
  username: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  health: string;
  healthDetail?: string | null;
}

export interface EditorBrand {
  id: string;
  name: string;
  description?: string | null;
  timezone: string;
  logoUrl?: string | null;
  role: string;
  allAccounts: EditorAccount[];
}

const HEALTH_LABEL: Record<string, { text: string; tone: string }> = {
  HEALTHY: { text: "Connected", tone: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  EXPIRING: { text: "Expiring soon", tone: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  RECONNECT: { text: "Needs reconnect", tone: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  ERROR: { text: "Error", tone: "bg-red-500/15 text-red-700 dark:text-red-300" },
  DISCONNECTED: { text: "Disconnected", tone: "bg-neutral-500/15 text-neutral-700 dark:text-neutral-300" },
};

/**
 * Brand editor: image, name, description, timezone, and the social accounts connected to THIS brand.
 * Connecting always passes the brand id, so the account lands on this brand even if another one is selected.
 */
export function BrandEditorDialog({
  brand,
  currentId,
  onClose,
}: {
  brand: EditorBrand;
  currentId: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const canEdit = brand.role === "OWNER" || brand.role === "ADMIN";
  const fileRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState(brand.name);
  const [description, setDescription] = useState(brand.description ?? "");
  const [timezone, setTimezone] = useState(brand.timezone);
  /** undefined = keep the saved image, null = remove it, string = new image (data URL or https link). */
  const [logo, setLogo] = useState<string | null | undefined>(undefined);
  const [linkText, setLinkText] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [busy, setBusy] = useState<string | null>(null);
  const [blueskyOpen, setBlueskyOpen] = useState(false);
  const [blueskyHandle, setBlueskyHandle] = useState("");
  const [blueskyPassword, setBlueskyPassword] = useState("");
  const [blueskyError, setBlueskyError] = useState<string | null>(null);

  const shownLogo = logo === undefined ? brand.logoUrl : logo;
  const dirty =
    name.trim() !== brand.name ||
    description.trim() !== (brand.description ?? "") ||
    timezone !== brand.timezone ||
    logo !== undefined;

  async function pickFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      setLogo(await imageFileToLogoDataUrl(file));
      setSaved(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not read that image.");
    }
    if (fileRef.current) fileRef.current.value = "";
  }

  function useLink() {
    const value = linkText.trim();
    if (!/^https:\/\//i.test(value)) {
      setError("Paste an https:// link to a PNG, JPG, WEBP, or GIF image.");
      return;
    }
    setError(null);
    setLogo(value);
    setSaved(false);
  }

  async function save() {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const body: Record<string, unknown> = { name, description, timezone };
      if (logo !== undefined) body.logoUrl = logo;
      const response = await fetch(`/api/brands/${brand.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json().catch(() => null)) as { ok?: boolean; error?: { message?: string } | string } | null;
      if (!response.ok || !payload?.ok) {
        const message = typeof payload?.error === "string" ? payload.error : payload?.error?.message;
        setError(message ?? "Couldn't save the brand. Try again.");
        return;
      }
      setSaved(true);
      setLogo(undefined);
      setLinkText("");
      toast.success("Brand saved");
      router.refresh();
    } catch {
      setError("Couldn't save the brand. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function startConnect(platform: PlatformId, addAnother = false, bluesky?: { handle: string; appPassword: string }) {
    if (busy) return;
    setBusy(platform);
    try {
      // Facebook and LinkedIn bring back several pages; the page picker lives on Accounts and works on the selected brand.
      if ((platform === "FACEBOOK" || platform === "LINKEDIN") && brand.id !== currentId) {
        await switchWorkspace(brand.id);
      }
      const result = await connectAccount({ platform, addAnother, workspaceId: brand.id, bluesky });
      if (!result.ok) {
        if ("soon" in result && result.soon) toast.info("Connecting opens soon");
        else if ("needsBluesky" in result && result.needsBluesky) {
          setBlueskyOpen(true);
          setBlueskyError(result.error ?? null);
        } else toast.error(("error" in result && result.error) || "That network did not open. Try again.");
        return;
      }
      if ("url" in result && result.url) {
        window.open(result.url, "_self");
        return;
      }
      setBlueskyOpen(false);
      toast.success("message" in result && result.message ? result.message : platform === "BLUESKY" ? "Bluesky connected" : "Connected");
      router.refresh();
    } catch {
      toast.error("That network did not open. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function startBluesky() {
    setBlueskyError(null);
    await startConnect("BLUESKY", false, { handle: blueskyHandle, appPassword: blueskyPassword });
    setBlueskyPassword("");
  }

  async function runOnAccount(account: EditorAccount, kind: "disconnect" | "reconnect") {
    if (busy) return;
    if (kind === "disconnect" && !window.confirm(`Disconnect @${account.username.replace(/^@/, "")}? Posts scheduled to it will not be published.`)) return;
    setBusy(account.id);
    try {
      const result = kind === "disconnect" ? await disconnectAccount(account.id, brand.id) : await reconnectAccount(account.id, brand.id);
      if (!result.ok) {
        if ("soon" in result && result.soon) toast.info("Connecting opens soon");
        else if ("needsBluesky" in result && result.needsBluesky) {
          setBlueskyHandle(account.username.replace(/^@/, ""));
          setBlueskyOpen(true);
        } else toast.error(("error" in result && result.error) || "That did not work.");
        return;
      }
      const extra = result as { url?: string; message?: string };
      if (extra.url) {
        window.open(extra.url, "_self");
        return;
      }
      toast.success(kind === "disconnect" ? "Account disconnected" : extra.message || "Account reconnected");
      router.refresh();
    } catch {
      toast.error("That did not work. Try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] gap-5 overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{canEdit ? "Edit brand" : "Brand details"}</DialogTitle>
          <DialogDescription>
            {canEdit ? "Change the image, name and description, and connect this brand's social media." : "Only a brand admin or owner can change this brand."}
          </DialogDescription>
        </DialogHeader>

        <section className="space-y-3" aria-label="Brand image">
          <h3 className="text-sm font-medium">Brand image</h3>
          <div className="flex flex-wrap items-center gap-4">
            <BrandAvatar name={name || brand.name} logoUrl={shownLogo} size="lg" />
            {canEdit ? (
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap gap-2">
                  <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" aria-label="Upload brand image" onChange={(event) => void pickFile(event.target.files?.[0])} />
                  <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                    <ImageUp className="size-4" /> Upload image
                  </Button>
                  <Button type="button" variant="outline" size="sm" disabled={!shownLogo} onClick={() => { setLogo(null); setLinkText(""); setSaved(false); }}>
                    <Trash2 className="size-4" /> Remove image
                  </Button>
                </div>
                <div className="flex gap-2">
                  <Input value={linkText} onChange={(event) => setLinkText(event.target.value)} placeholder="…or paste an https:// image link" inputMode="url" aria-label="Image link" />
                  <Button type="button" variant="outline" size="sm" onClick={useLink} disabled={!linkText.trim()}>
                    Use link
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  PNG, JPG, WEBP or GIF. Large pictures are shrunk to fit.
                  {logo === null ? " The image will be removed when you save." : logo ? " New image ready: save to apply it." : ""}
                </p>
              </div>
            ) : null}
          </div>
        </section>

        <section className="space-y-3" aria-label="Brand details">
          <h3 className="text-sm font-medium">Details</h3>
          <div className="space-y-2">
            <Label htmlFor="brand-editor-name">Brand name</Label>
            <Input id="brand-editor-name" value={name} maxLength={80} disabled={!canEdit} onChange={(event) => { setName(event.target.value); setSaved(false); }} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="brand-editor-description">Description</Label>
            <Textarea
              id="brand-editor-description"
              value={description}
              maxLength={BRAND_DESCRIPTION_MAX}
              rows={4}
              disabled={!canEdit}
              placeholder="What this brand is about, in a few lines."
              className="min-h-24"
              onChange={(event) => { setDescription(event.target.value); setSaved(false); }}
            />
            <p className="text-right text-xs text-muted-foreground">{description.length}/{BRAND_DESCRIPTION_MAX}</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="brand-editor-timezone">Timezone</Label>
            <select
              id="brand-editor-timezone"
              value={timezone}
              disabled={!canEdit}
              onChange={(event) => { setTimezone(event.target.value); setSaved(false); }}
              className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm disabled:opacity-50"
            >
              {(TIMEZONES.includes(timezone as (typeof TIMEZONES)[number]) ? TIMEZONES : [timezone, ...TIMEZONES]).map((zone) => (
                <option key={zone} value={zone}>{zone}</option>
              ))}
            </select>
          </div>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          {canEdit ? (
            <div className="flex items-center gap-3">
              <Button type="button" onClick={() => void save()} disabled={saving || !dirty || name.trim().length < 2}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : null} {saving ? "Saving…" : "Save changes"}
              </Button>
              {saved && !dirty ? (
                <span role="status" className="flex items-center gap-1 text-sm text-emerald-600 dark:text-emerald-400">
                  <Check className="size-4" /> Saved
                </span>
              ) : null}
            </div>
          ) : null}
        </section>

        <section className="space-y-3" aria-label="Connected social media">
          <div>
            <h3 className="text-sm font-medium">Connected social media</h3>
            <p className="text-xs text-muted-foreground">
              {canEdit ? "Accounts you connect here are added to this brand only." : "An admin of this brand connects accounts."}
            </p>
          </div>
          <ul className="divide-y divide-border rounded-xl border border-border">
            {PLATFORMS.map((platform) => {
              const rows = brand.allAccounts.filter((account) => account.platform === platform.id);
              const active = rows.filter((account) => account.health !== "DISCONNECTED");
              return (
                <li key={platform.id} className="space-y-2 px-3 py-2.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <NetworkMark platform={platform.id} tone={active.length ? "color" : "muted"} />
                    <span className="min-w-0 flex-1 text-sm font-medium">{platform.label}</span>
                    {canEdit ? (
                      <Button
                        type="button"
                        variant={active.length ? "ghost" : "outline"}
                        size="sm"
                        disabled={busy !== null}
                        onClick={() => (platform.id === "BLUESKY" ? setBlueskyOpen((open) => !open) : void startConnect(platform.id, active.length > 0))}
                      >
                        {busy === platform.id ? <Loader2 className="size-3.5 animate-spin" /> : null}
                        {active.length ? "Add another" : platform.id === "QUORA" ? "Turn on" : "Connect"}
                      </Button>
                    ) : active.length === 0 ? (
                      <span className="text-xs text-muted-foreground">Not connected</span>
                    ) : null}
                  </div>
                  {rows.map((account) => {
                    const status = HEALTH_LABEL[account.health] ?? HEALTH_LABEL.ERROR;
                    return (
                      <div key={account.id} className="flex flex-wrap items-center gap-2 pl-11 text-sm">
                        <span className="min-w-0 flex-1 truncate" title={account.healthDetail ?? undefined}>
                          @{account.username.replace(/^@/, "")}
                          {account.displayName && account.displayName !== account.username ? <span className="ml-1.5 text-xs text-muted-foreground">{account.displayName}</span> : null}
                        </span>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${status.tone}`}>{status.text}</span>
                        {canEdit ? (
                          account.health === "DISCONNECTED" ? (
                            <Button type="button" variant="outline" size="xs" disabled={busy !== null} onClick={() => void runOnAccount(account, "reconnect")}>
                              {busy === account.id ? <Loader2 className="size-3 animate-spin" /> : null} Reconnect
                            </Button>
                          ) : (
                            <>
                              {account.health !== "HEALTHY" ? (
                                <Button type="button" variant="outline" size="xs" disabled={busy !== null} onClick={() => void runOnAccount(account, "reconnect")}>
                                  Reconnect
                                </Button>
                              ) : null}
                              <Button type="button" variant="ghost" size="xs" disabled={busy !== null} onClick={() => void runOnAccount(account, "disconnect")}>
                                Disconnect
                              </Button>
                            </>
                          )
                        ) : null}
                      </div>
                    );
                  })}
                  {platform.id === "BLUESKY" && blueskyOpen && canEdit ? (
                    <div className="ml-11 space-y-2 rounded-lg bg-muted/50 p-3">
                      <p className="text-xs text-muted-foreground">
                        Bluesky connects with your handle and an app password (Bluesky → Settings → App passwords), not your login password. Sozal passes it on and does not keep it.
                      </p>
                      <Input value={blueskyHandle} onChange={(event) => setBlueskyHandle(event.target.value)} placeholder="name.bsky.social" autoComplete="off" aria-label="Bluesky handle" />
                      <Input value={blueskyPassword} onChange={(event) => setBlueskyPassword(event.target.value)} placeholder="abcd-efgh-ijkl-mnop" type="password" autoComplete="off" aria-label="Bluesky app password" />
                      {blueskyError ? <p role="alert" className="text-xs text-destructive">{blueskyError}</p> : null}
                      <Button type="button" size="sm" disabled={busy !== null || !blueskyHandle.trim() || !blueskyPassword.trim()} onClick={() => void startBluesky()}>
                        {busy === "BLUESKY" ? "Connecting…" : "Connect Bluesky"}
                      </Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      </DialogContent>
    </Dialog>
  );
}
