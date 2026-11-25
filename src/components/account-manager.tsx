"use client";

import { useState } from "react";

import { connectAccount, disconnectAccount, reconnectAccount } from "@/actions/accounts";
import { StatusPill } from "@/components/status-pill";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PLATFORMS, platformById, type PlatformId } from "@/lib/platforms";

export interface AccountRow {
  id: string;
  platform: string;
  username: string;
  displayName: string;
  health: string;
  healthDetail: string | null;
}

export function AccountManager({ accounts, demo, canManage }: { accounts: AccountRow[]; demo: boolean; canManage: boolean }) {
  const [platform, setPlatform] = useState<PlatformId>("INSTAGRAM");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function connect() {
    setPending(true);
    setError(null);
    const result = await connectAccount({ platform, username, displayName });
    setPending(false);
    if (!result.ok) {
      setError(result.error ?? "Could not connect that account.");
      return;
    }
    if ("url" in result && result.url) {
      window.location.href = result.url;
      return;
    }
    setUsername("");
    setDisplayName("");
    window.location.reload();
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-[28px] font-normal tracking-[-0.02em]">Accounts</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {demo
            ? "This workspace is a preview. Accounts you add here are for practice, and posts are not sent to the networks."
            : "Connect opens the network’s own login through Post for Me. Sozal never asks this browser for the network password."}
        </p>
      </div>
      {accounts.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">No accounts yet. Connect the first one for this brand.</p>
      ) : (
        <ul className="space-y-3">
          {accounts.map((account) => (
            <li key={account.id} className="flex flex-col gap-3 rounded-[18px] bg-background px-4 py-4 shadow-[0_0_0_1px_#1e1d1c0f] sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--peach)] text-xs font-medium">
                  {(platformById(account.platform)?.label ?? "So").slice(0, 2)}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-medium">@{account.username}</p>
                  <p className="truncate text-sm text-muted-foreground">{platformById(account.platform)?.label} · {account.displayName}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill status={account.health} />
                {canManage && account.health !== "HEALTHY" ? (
                  <Button size="sm" onClick={() => reconnectAccount(account.id).then(() => window.location.reload())}>Reconnect</Button>
                ) : null}
                {canManage && account.health !== "DISCONNECTED" ? (
                  <Button size="sm" variant="outline" onClick={() => disconnectAccount(account.id).then(() => window.location.reload())}>Disconnect</Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {canManage ? (
        <div className="max-w-md space-y-3 rounded-[24px] bg-secondary p-5">
          <h2 className="text-sm font-medium">Connect an account</h2>
          <div className="space-y-2">
            <Label htmlFor="platform">Network</Label>
            <select id="platform" className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm" value={platform} onChange={(event) => setPlatform(event.target.value as PlatformId)}>
              {PLATFORMS.map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </select>
          </div>
          {demo ? (
            <>
              <div className="space-y-2">
                <Label htmlFor="username">Username</Label>
                <Input id="username" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="northwind" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="display">Display name</Label>
                <Input id="display" value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Northwind" />
              </div>
            </>
          ) : null}
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <Button type="button" disabled={pending} onClick={connect}>{pending ? "Connecting…" : demo ? "Add practice account" : "Continue to the network"}</Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">You can view accounts. An admin connects them.</p>
      )}
    </div>
  );
}
