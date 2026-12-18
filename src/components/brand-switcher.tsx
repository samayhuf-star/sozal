"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, ChevronDown, LayoutGrid, Loader2, Plus, Settings2 } from "lucide-react";

import { switchWorkspace } from "@/actions/workspace";
import { BrandAvatar } from "@/components/brand-avatar";
import { NewBrandDialog } from "@/components/new-brand-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { runAction } from "@/lib/action-toast";

export interface SwitcherBrand {
  id: string;
  name: string;
  logoUrl?: string | null;
}

/**
 * Header brand switcher (mobile + desktop): current brand with avatar + chevron.
 * Choosing scopes Queue, Calendar, Stats, Analytics, Upcoming and History (cookie + refresh).
 */
export function BrandSwitcher({
  brands,
  currentId,
  all,
  canCreate,
  limitMessage,
}: {
  brands: SwitcherBrand[];
  currentId: string;
  all: boolean;
  canCreate: boolean;
  limitMessage: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [optimistic, setOptimistic] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const selected = optimistic ?? (all ? "all" : currentId);
  const current = brands.find((brand) => brand.id === selected);

  function choose(id: string) {
    if (id === selected) return;
    setOptimistic(id);
    const name = id === "all" ? "All brands" : (brands.find((brand) => brand.id === id)?.name ?? "brand");
    startTransition(async () => {
      const result = await runAction(switchWorkspace(id), { success: `Showing ${name}`, error: "Couldn't switch brand" });
      if (result?.ok) router.refresh();
      setOptimistic(null);
    });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="flex h-9 max-w-[min(60vw,260px)] min-w-0 items-center gap-2 rounded-full border border-border bg-card py-1 pr-2.5 pl-1.5 text-[13px] font-medium hover:border-border-strong hover:bg-muted"
            aria-label={`Current brand: ${current?.name ?? "All brands"}. Change brand`}
          >
            {selected === "all" ? (
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-secondary">
                <LayoutGrid className="size-3.5" strokeWidth={1.75} />
              </span>
            ) : (
              <BrandAvatar name={current?.name ?? "Brand"} logoUrl={current?.logoUrl} size="xs" />
            )}
            <span className="truncate">{selected === "all" ? "All brands" : (current?.name ?? "Brand")}</span>
            {pending ? <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" /> : <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64 p-1.5">
          <DropdownMenuLabel className="px-2 py-1 text-[11px] font-normal text-muted-foreground">Show posts and stats for</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => choose("all")} className="gap-2 rounded-lg px-2 py-2">
            <span className="grid size-6 place-items-center rounded-full bg-secondary">
              <LayoutGrid className="size-3.5" strokeWidth={1.75} />
            </span>
            <span className="flex-1">All brands</span>
            {selected === "all" ? <Check className="size-4 text-primary" /> : null}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <div className="max-h-[45vh] overflow-y-auto">
            {brands.map((brand) => (
              <DropdownMenuItem key={brand.id} onSelect={() => choose(brand.id)} className="gap-2 rounded-lg px-2 py-2">
                <BrandAvatar name={brand.name} logoUrl={brand.logoUrl} size="xs" />
                <span className="min-w-0 flex-1 truncate">{brand.name}</span>
                {selected === brand.id ? <Check className="size-4 text-primary" /> : null}
              </DropdownMenuItem>
            ))}
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setNewOpen(true)} className="gap-2 rounded-lg px-2 py-2">
            <Plus className="size-4" /> New brand
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => router.push("/dashboard/brands")} className="gap-2 rounded-lg px-2 py-2">
            <Settings2 className="size-4" /> Manage brands
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <NewBrandDialog open={newOpen} onOpenChange={setNewOpen} blocked={!canCreate} blockMessage={limitMessage} />
    </>
  );
}
