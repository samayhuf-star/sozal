"use client";

import { MoreHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { connectAccount, disconnectAccount, reconnectAccount, refreshAccounts } from "@/actions/accounts";
import { NetworkMark } from "@/components/network-mark";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { statusDot } from "@/lib/account-health";
import { PLATFORMS, type PlatformId } from "@/lib/platforms";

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
  green: "bg-[#3d9a6a]",
  red: "bg-[#e15b5b]",
  grey: "bg-transparent shadow-[0_0_0_1.5px_#1e1d1c33]",
};

export function AccountManager({ accounts, canManage, failed }: { accounts: AccountRow[]; demo: boolean; canManage: boolean; failed?: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (failed) toast("That network did not connect. Try the card again.");
  }, [failed]);

  async function connect(platform: PlatformId) {
    if (!canManage || pending) return;
    setPending(platform);
    const result = await connectAccount({ platform });
    if (!result.ok) {
      setPending(null);
      if ("soon" in result && result.soon) {
        toast("Connecting opens soon");
        return;
      }
      toast(result.error ?? "That network did not open.");
      return;
    }
    if ("url" in result && result.url) {
      window.location.href = result.url;
      return;
    }
    setPending(null);
  }

  async function refresh() {
    setRefreshing(true);
    const result = await refreshAccounts();
    setRefreshing(false);
    if (!result.ok) {
      if ("soon" in result && result.soon) {
        toast("Connecting opens soon");
        return;
      }
      toast(result.error ?? "Status could not be refreshed.");
      return;
    }
    router.refresh();
  }

  async function run(action: () => Promise<{ ok: boolean; error?: string; url?: string; soon?: boolean }>) {
    const result = await action();
    if (!result.ok) {
      if (result.soon) {
        toast("Connecting opens soon");
        return;
      }
      toast(result.error ?? "That did not work.");
      return;
    }
    if (result.url) {
      window.location.href = result.url;
      return;
    }
    router.refresh();
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-normal tracking-[-0.02em]">Accounts</h1>
          <p className="mt-1 max-w-lg text-sm text-muted-foreground">
            {canManage ? "Tap a network. Its own login opens, then the account lands back on this page." : "You can view accounts. An admin connects them."}
          </p>
        </div>
        {canManage ? (
          <button type="button" onClick={refresh} disabled={refreshing} className="inline-flex h-8 items-center rounded-full bg-secondary px-3 text-[13px] font-medium text-foreground">
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        ) : null}
      </div>
      <ul className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {PLATFORMS.map((platform) => {
          const rows = accounts.filter((account) => account.platform === platform.id);
          const health = rows.some((account) => account.health === "HEALTHY") ? "HEALTHY" : rows[0]?.health ?? null;
          const dot = statusDot(health);
          return (
            <li key={platform.id}>
              <article
                className={`flex h-full flex-col rounded-[18px] bg-background p-3 shadow-[0_0_0_1px_#1e1d1c0f] ${canManage ? "cursor-pointer hover:bg-secondary/60" : ""}`}
                onClick={() => connect(platform.id)}
              >
                <div className="flex items-center gap-2">
                  <NetworkMark platform={platform.id} />
                  <p className="min-w-0 flex-1 text-sm font-medium leading-tight">{platform.label}</p>
                  <span className={`size-2 shrink-0 rounded-full ${dotClass[dot]}`} title={rows[0]?.healthDetail ?? (dot === "grey" ? "Not connected" : health ?? "")} />
                </div>
                {rows.length === 0 ? (
                  <p className="mt-3 text-xs text-muted-foreground">{pending === platform.id ? "Opening…" : "Not connected"}</p>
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
                        <span className="min-w-0 flex-1 truncate text-xs">@{account.username}</span>
                        {canManage ? (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button type="button" className="grid size-6 shrink-0 place-items-center rounded-full hover:bg-background" aria-label={`Actions for @${account.username}`} onClick={(event) => event.stopPropagation()}>
                                <MoreHorizontal className="size-3.5" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" onClick={(event) => event.stopPropagation()}>
                              <DropdownMenuItem onSelect={() => run(() => reconnectAccount(account.id))}>Reconnect</DropdownMenuItem>
                              {account.health !== "DISCONNECTED" ? (
                                <DropdownMenuItem variant="destructive" onSelect={() => run(() => disconnectAccount(account.id))}>Disconnect</DropdownMenuItem>
                              ) : null}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
