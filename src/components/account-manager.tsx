"use client";

import { MoreHorizontal, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { connectAccount, disconnectAccount, keepPickedAccounts, reconnectAccount, refreshAccounts, removeAccount } from "@/actions/accounts";
import { EmptyState } from "@/components/empty-state";
import { NetworkMark } from "@/components/network-mark";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { statusDot } from "@/lib/account-health";
import { isReminderPlatform, PLATFORMS, type PlatformId } from "@/lib/platforms";

export interface AccountRow {
  id: string;
  platform: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  health: string;
  healthDetail: string | null;
}

const dotClass = {
  green: "bg-success",
  red: "bg-destructive",
  grey: "bg-transparent shadow-[0_0_0_1.5px_var(--border-strong)]",
};

export function AccountManager({
  accounts,
  canManage,
  added,
  sameAccount,
  sameNetwork,
  failed,
  failedNetwork,
  failedReason,
  pickPages = [],
  pickPlatform,
}: {
  accounts: AccountRow[];
  demo: boolean;
  canManage: boolean;
  added?: boolean;
  sameAccount?: boolean;
  sameNetwork?: string;
  failed?: boolean;
  failedNetwork?: string;
  failedReason?: string;
  pickPages?: { id: string; name: string; existing?: boolean }[];
  pickPlatform?: "FACEBOOK" | "LINKEDIN";
}) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [pickOpen, setPickOpen] = useState(pickPages.length > 1);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(pickPages.filter((page) => page.existing).map((page) => page.id)));
  const [pickError, setPickError] = useState<string | null>(null);
  const [pickPending, setPickPending] = useState(false);
  const pickLinkedIn = pickPlatform === "LINKEDIN";

  function closePicker() {
    setPickOpen(false);
    router.replace("/dashboard/accounts");
  }

  async function savePicked() {
    if (pickPending) return;
    if (picked.size === 0) {
      setPickError(pickLinkedIn ? "Tick at least one account to keep." : "Tick at least one page to keep.");
      return;
    }
    setPickPending(true);
    setPickError(null);
    try {
      const keep = pickPages.filter((page) => picked.has(page.id)).map((page) => page.id);
      const remove = pickPages.filter((page) => !picked.has(page.id)).map((page) => page.id);
      const result = await keepPickedAccounts({ platform: pickLinkedIn ? "LINKEDIN" : "FACEBOOK", keep, remove });
      if (!result.ok) {
        setPickError(result.error ?? "That did not work. Try again.");
        return;
      }
      const noun = pickLinkedIn ? "LinkedIn account" : "Facebook page";
      toast.success(keep.length === 1 ? `Kept 1 ${noun}.` : `Kept ${keep.length} ${noun}s.`);
      closePicker();
      router.refresh();
    } catch {
      setPickError("That did not work. Try again.");
    } finally {
      setPickPending(false);
    }
  }
  const [blueskyOpen, setBlueskyOpen] = useState(false);
  const [blueskyError, setBlueskyError] = useState<string | null>(null);
  const [blueskyPending, setBlueskyPending] = useState(false);
  const [blueskyPrefill, setBlueskyPrefill] = useState("");
  const [blueskyAddAnother, setBlueskyAddAnother] = useState(false);
  const [quoraOpen, setQuoraOpen] = useState(false);
  const [quoraName, setQuoraName] = useState("");
  const [quoraError, setQuoraError] = useState<string | null>(null);
  const [quoraPending, setQuoraPending] = useState(false);

  useEffect(() => {
    if (added) {
      toast.success("Account connected. Any account you already had on this network is still here.");
      router.replace("/dashboard/accounts");
    }
  }, [added, router]);

  useEffect(() => {
    if (!sameAccount) return;
    const network = sameNetwork ? (PLATFORMS.find((entry) => entry.id === sameNetwork.toUpperCase())?.label ?? sameNetwork.replace(/_/g, " ")) : "That network";
    toast.warning(
      `${network} signed in to an account this brand already has, so nothing new was added. To add a second one, sign out of ${network} in this browser (or use a private window), then press Add another account again and log in with the other account.`,
      { duration: 15000 },
    );
    router.replace("/dashboard/accounts");
  }, [sameAccount, sameNetwork, router]);

  useEffect(() => {
    if (!failed) return;
    const network = failedNetwork ? failedNetwork.replace(/_/g, " ") : "That network";
    const reason = failedReason?.trim();
    toast.error(reason ? `${network} did not connect: ${reason}` : `${network} did not connect. Try the card again.`);
  }, [failed, failedNetwork, failedReason]);

  function openBluesky(error?: string, options?: { handle?: string; addAnother?: boolean }) {
    setBlueskyError(error ?? null);
    setBlueskyPrefill(options?.handle ?? "");
    setBlueskyAddAnother(Boolean(options?.addAnother));
    setBlueskyOpen(true);
  }

  async function submitQuora(formData: FormData) {
    if (quoraPending) return;
    setQuoraPending(true);
    setQuoraError(null);
    try {
      const result = await connectAccount({ platform: "QUORA", addAnother: true, reminderName: String(formData.get("name") ?? "") });
      if (!result.ok) {
        setQuoraError(("error" in result && result.error) || "That did not work. Try again.");
        return;
      }
      setQuoraOpen(false);
      setQuoraName("");
      toast.success(("message" in result && result.message) || "Quora account added");
      router.refresh();
    } catch {
      setQuoraError("That did not work. Try again.");
    } finally {
      setQuoraPending(false);
    }
  }

  async function submitBluesky(formData: FormData) {
    if (blueskyPending) return;
    setBlueskyPending(true);
    setBlueskyError(null);
    try {
      const result = await connectAccount({
        platform: "BLUESKY",
        bluesky: {
          handle: String(formData.get("handle") ?? ""),
          appPassword: String(formData.get("appPassword") ?? ""),
        },
        addAnother: blueskyAddAnother,
      });
      if (!result.ok) {
        if ("soon" in result && result.soon) {
          setBlueskyOpen(false);
          toast.info("Connecting opens soon");
          return;
        }
        setBlueskyError(result.error ?? "Bluesky did not connect. Try again.");
        return;
      }
      if ("url" in result && result.url) {
        window.open(result.url, "_self");
        return;
      }
      setBlueskyOpen(false);
      toast.success("Bluesky connected");
      router.refresh();
    } catch {
      setBlueskyError("Bluesky did not connect. Try again.");
    } finally {
      setBlueskyPending(false);
    }
  }

  async function connect(platform: PlatformId, addAnother = false) {
    if (!canManage) {
      toast("You can view accounts. An admin connects them.");
      return;
    }
    // Bluesky signs in with a handle and an app password instead of a login page.
    if (platform === "BLUESKY") {
      openBluesky(undefined, { addAnother });
      return;
    }
    // Quora has no login: an extra Quora account is just a named email reminder.
    if (platform === "QUORA" && addAnother) {
      setQuoraError(null);
      setQuoraOpen(true);
      return;
    }
    if (pending) return;
    // Only Facebook shows its own page picker again. Every other network silently reuses the account this
    // browser is already signed in to, which gives back the account the brand already has.
    if (addAnother && platform !== "FACEBOOK" && typeof window !== "undefined") {
      const label = PLATFORMS.find((entry) => entry.id === platform)?.label ?? "that network";
      const ok = window.confirm(
        `Adding another ${label} account\n\n${label} reuses the account this browser is signed in to. To add a different one, sign out of ${label} first (or open Sozal in a private window), then continue and log in with the other account.\n\nContinue?`,
      );
      if (!ok) return;
    }
    setPending(platform);
    let timedOut = false;
    const timer = window.setTimeout(() => {
      timedOut = true;
      setPending(null);
      toast.error("That network did not open in time. Try the card again.");
    }, 20_000);
    try {
      const result = await connectAccount({ platform, addAnother });
      if (timedOut) return;
      window.clearTimeout(timer);
      if (!result.ok) {
        if ("soon" in result && result.soon) {
          toast.info("Connecting opens soon");
          return;
        }
        toast.error(result.error ?? "That network did not open. Try the card again.");
        return;
      }
      if ("url" in result && result.url) {
        window.open(result.url, "_self");
        return;
      }
      if ("message" in result && result.message) {
        toast.success(result.message);
        router.refresh();
        return;
      }
      toast.error("That network did not return a connect link. Try the card again.");
    } catch {
      if (timedOut) return;
      window.clearTimeout(timer);
      toast.error("That network did not open. Try the card again.");
    } finally {
      if (!timedOut) setPending(null);
    }
  }

  async function refresh() {
    setRefreshing(true);
    const result = await refreshAccounts();
    setRefreshing(false);
    if (!result.ok) {
      if ("soon" in result && result.soon) {
        toast.info("Connecting opens soon");
        return;
      }
      toast.error(result.error ?? "Status could not be refreshed.");
      return;
    }
    toast.success("Account status refreshed");
    router.refresh();
  }

  async function run(
    action: () => Promise<{ ok: boolean; error?: string; url?: string; soon?: boolean; message?: string; needsBluesky?: boolean }>,
    success?: string,
    blueskyHandle?: string,
  ) {
    if (pending) return;
    setPending("action");
    let timedOut = false;
    const timer = window.setTimeout(() => {
      timedOut = true;
      setPending(null);
      toast.error("That network did not open in time. Try the card again.");
    }, 20_000);
    try {
      const result = await action();
      if (timedOut) return;
      window.clearTimeout(timer);
      if (!result.ok) {
        if (result.soon) {
          toast.info("Connecting opens soon");
          return;
        }
        if (result.needsBluesky) {
          openBluesky(undefined, { handle: blueskyHandle });
          return;
        }
        toast.error(result.error ?? "That did not work.");
        return;
      }
      if (result.url) {
        window.open(result.url, "_self");
        return;
      }
      if (result.message || success) toast.success(result.message || success);
      router.refresh();
    } catch {
      if (timedOut) return;
      window.clearTimeout(timer);
      toast.error("That did not work. Try again.");
    } finally {
      if (!timedOut) setPending(null);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Accounts</h1>
          <p className="mt-1 max-w-lg text-sm text-muted-foreground">
            {canManage ? "Tap a network to connect it, or use Add another account to connect more than one on the same network. Each account is picked on its own when you post." : "You can view accounts. An admin connects them."}
          </p>
        </div>
        {canManage ? (
          <button type="button" onClick={refresh} disabled={refreshing} className="inline-flex h-8 items-center rounded-full bg-secondary px-3 text-[13px] font-medium text-foreground">
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        ) : null}
      </div>
      {accounts.length === 0 ? (
        <EmptyState
          compact
          className="mt-6"
          title="No accounts connected yet"
          description={
            canManage
              ? "Tap a network below to connect it. Posts, Stats and Analytics fill in once an account is connected."
              : "An admin of this brand connects accounts. On All brands, pick a brand tab to connect one."
          }
        />
      ) : null}
      <ul className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {PLATFORMS.map((platform) => {
          const rows = accounts.filter((account) => account.platform === platform.id);
          const health = rows.some((account) => account.health === "HEALTHY") ? "HEALTHY" : rows[0]?.health ?? null;
          const dot = statusDot(health);
          return (
            <li key={platform.id}>
              <article
                className={`flex h-full flex-col rounded-xl bg-card p-3 border border-border shadow-card ${canManage && rows.length === 0 ? "cursor-pointer hover:bg-secondary/60" : ""}`}
                onClick={rows.length === 0 ? () => connect(platform.id) : undefined}
              >
                <div className="flex items-center gap-2">
                  <NetworkMark platform={platform.id} />
                  <p className="min-w-0 flex-1 text-sm font-medium leading-tight">{platform.label}</p>
                  <span className={`size-2 shrink-0 rounded-full ${dotClass[dot]}`} title={rows[0]?.healthDetail ?? (dot === "grey" ? "Not connected" : health ?? "")} />
                </div>
                {rows.length === 0 ? (
                  <p className="mt-3 text-xs text-muted-foreground">
                    {pending === platform.id ? "Opening…" : isReminderPlatform(platform.id) ? "Tap to get email reminders" : "Not connected"}
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {rows.map((account) => (
                      <li key={account.id} className="flex items-center gap-2">
                        {account.avatarUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={account.avatarUrl} alt="" className="size-6 shrink-0 rounded-full object-cover" />
                        ) : (
                          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-secondary text-[10px] uppercase">{account.username.slice(0, 1)}</span>
                        )}
                        <span className="min-w-0 flex-1 truncate text-xs" title={account.healthDetail ?? undefined}>@{account.username}</span>
                        <span
                          className={`size-1.5 shrink-0 rounded-full ${dotClass[statusDot(account.health)]}`}
                          title={account.health === "HEALTHY" ? "Connected" : account.healthDetail ?? account.health.toLowerCase()}
                        />
                        {canManage ? (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button type="button" className="grid size-6 shrink-0 place-items-center rounded-full hover:bg-secondary" aria-label={`Actions for @${account.username}`} onClick={(event) => event.stopPropagation()}>
                                <MoreHorizontal className="size-3.5" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" onClick={(event) => event.stopPropagation()}>
                              {isReminderPlatform(account.platform) ? (
                                account.health === "DISCONNECTED" ? (
                                  <DropdownMenuItem onSelect={() => run(() => reconnectAccount(account.id))}>Turn back on</DropdownMenuItem>
                                ) : null
                              ) : (
                                <DropdownMenuItem onSelect={() => run(() => reconnectAccount(account.id), undefined, account.username)}>Reconnect</DropdownMenuItem>
                              )}
                              {account.health === "DISCONNECTED" && !isReminderPlatform(account.platform) ? (
                                <DropdownMenuItem variant="destructive" onSelect={() => run(() => removeAccount(account.id), "Account removed")}>Remove</DropdownMenuItem>
                              ) : null}
                              {account.health !== "DISCONNECTED" ? (
                                <DropdownMenuItem variant="destructive" onSelect={() => run(() => disconnectAccount(account.id), "Account disconnected")}>Disconnect</DropdownMenuItem>
                              ) : null}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
                {rows.length > 0 && canManage ? (
                  <button
                    type="button"
                    disabled={pending !== null}
                    onClick={(event) => {
                      event.stopPropagation();
                      void connect(platform.id, true);
                    }}
                    className="mt-3 inline-flex h-7 items-center gap-1 self-start rounded-full bg-secondary px-2.5 text-xs font-medium text-foreground hover:bg-secondary/70 disabled:opacity-50"
                  >
                    <Plus className="size-3" />
                    {pending === platform.id ? "Opening…" : "Add another account"}
                  </button>
                ) : null}
              </article>
            </li>
          );
        })}
      </ul>
      <Dialog open={pickOpen} onOpenChange={(open) => (!open && !pickPending ? closePicker() : undefined)}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>
              {pickLinkedIn ? "Post as your profile or a company page?" : "Which Facebook pages should this brand post to?"}
            </DialogTitle>
            <DialogDescription>
              {pickLinkedIn
                ? `LinkedIn connected ${pickPages.length} accounts: your profile and the company pages you manage. Tick the ones this brand should post to. The rest are removed from this brand.`
                : `Facebook connected ${pickPages.length} pages. Tick the ones to keep. The rest are removed from this brand.`}
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-72 space-y-1 overflow-y-auto">
            {pickPages.map((page) => (
              <li key={page.id}>
                <label className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 hover:bg-secondary/60">
                  <Checkbox
                    checked={picked.has(page.id)}
                    onCheckedChange={(checked) =>
                      setPicked((current) => {
                        const next = new Set(current);
                        if (checked === true) next.add(page.id);
                        else next.delete(page.id);
                        return next;
                      })
                    }
                  />
                  <span className="text-sm">{page.name}{page.existing ? <span className="ml-1.5 text-xs text-muted-foreground">already connected</span> : null}</span>
                </label>
              </li>
            ))}
          </ul>
          {pickError ? <p className="text-sm text-destructive">{pickError}</p> : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={closePicker} disabled={pickPending}>
              Keep all
            </Button>
            <Button type="button" onClick={savePicked} disabled={pickPending}>
              {pickPending ? "Saving…" : "Keep ticked pages"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={quoraOpen} onOpenChange={(open) => !quoraPending && setQuoraOpen(open)}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>Add another Quora account</DialogTitle>
            <DialogDescription>
              Quora has no login to connect. Give this Quora profile a name. Pick it in a post and Sozal emails you the text when it&apos;s due.
            </DialogDescription>
          </DialogHeader>
          <form action={submitQuora} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="quora-name">Profile name</Label>
              <Input id="quora-name" name="name" value={quoraName} onChange={(event) => setQuoraName(event.target.value)} placeholder="e.g. Samay Vashisht" autoComplete="off" maxLength={60} required />
            </div>
            {quoraError ? <p className="text-sm text-destructive">{quoraError}</p> : null}
            <DialogFooter>
              <Button type="submit" disabled={quoraPending}>
                {quoraPending ? "Adding…" : "Add account"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={blueskyOpen} onOpenChange={(open) => !blueskyPending && setBlueskyOpen(open)}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>{blueskyAddAnother ? "Add another Bluesky account" : "Connect Bluesky"}</DialogTitle>
            <DialogDescription>
              Bluesky connects with your handle and an app password, not your login password. Make one in Bluesky under
              Settings, Privacy and security, App passwords.
            </DialogDescription>
          </DialogHeader>
          <form action={submitBluesky} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="bluesky-handle">Handle</Label>
              <Input id="bluesky-handle" name="handle" key={blueskyPrefill} defaultValue={blueskyPrefill} placeholder="name.bsky.social" autoComplete="off" autoCapitalize="none" spellCheck={false} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bluesky-app-password">App password</Label>
              <Input id="bluesky-app-password" name="appPassword" type="password" placeholder="abcd-efgh-ijkl-mnop" autoComplete="off" required />
              <p className="text-xs text-muted-foreground">Sozal passes it to Post for Me to connect and does not keep it.</p>
            </div>
            {blueskyError ? <p className="text-sm text-destructive">{blueskyError}</p> : null}
            <DialogFooter>
              <Button type="submit" disabled={blueskyPending}>
                {blueskyPending ? "Connecting…" : "Connect"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
