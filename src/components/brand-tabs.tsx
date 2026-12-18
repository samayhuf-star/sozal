"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { LayoutGrid, Plus, Settings2 } from "lucide-react";

import { switchWorkspace } from "@/actions/workspace";
import { BrandAvatar } from "@/components/brand-avatar";
import { NewBrandDialog } from "@/components/new-brand-dialog";

export interface TabBrand {
  id: string;
  name: string;
  logoUrl?: string | null;
}

/** Horizontal brand tabs: "All brands" first, then one tab per brand. The selection scopes the whole dashboard. */
export function BrandTabs({
  brands,
  currentId,
  all,
  canCreate,
  limitMessage,
}: {
  brands: TabBrand[];
  currentId: string;
  all: boolean;
  canCreate: boolean;
  limitMessage: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [newOpen, setNewOpen] = useState(false);
  const [optimistic, setOptimistic] = useState<string | null>(null);
  const activeRef = useRef<HTMLButtonElement | null>(null);
  const selected = optimistic ?? (all ? "all" : currentId);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [selected]);

  function choose(id: string) {
    if (id === selected) return;
    setOptimistic(id);
    startTransition(async () => {
      await switchWorkspace(id);
      router.refresh();
      setOptimistic(null);
    });
  }

  const tab = (active: boolean) =>
    `flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
      active ? "border-brand-300 bg-brand-50 text-brand-700 shadow-[0_1px_2px_rgba(255,90,31,0.12)]" : "border-border bg-card text-ink-secondary hover:border-border-strong hover:text-foreground"
    }`;

  return (
    <div className="sticky top-0 z-20 border-b border-border bg-card/90 backdrop-blur">
      <div className={`mx-auto flex w-full max-w-5xl items-center gap-2 overflow-x-auto px-4 py-2.5 sm:px-8 ${pending ? "opacity-70" : ""}`} role="tablist" aria-label="Brands">
        <button
          type="button"
          role="tab"
          aria-selected={selected === "all"}
          ref={selected === "all" ? activeRef : undefined}
          onClick={() => choose("all")}
          className={tab(selected === "all")}
        >
          <LayoutGrid className="size-3.5" strokeWidth={1.75} />
          All brands
        </button>
        {brands.map((brand) => (
          <button
            key={brand.id}
            type="button"
            role="tab"
            aria-selected={selected === brand.id}
            ref={selected === brand.id ? activeRef : undefined}
            onClick={() => choose(brand.id)}
            className={tab(selected === brand.id)}
          >
            <BrandAvatar name={brand.name} logoUrl={brand.logoUrl} size="xs" />
            {brand.name}
          </button>
        ))}
        <button type="button" onClick={() => setNewOpen(true)} className={tab(false)} aria-label="New brand">
          <Plus className="size-3.5" />
          New
        </button>
        <button type="button" onClick={() => router.push("/dashboard/brands")} className={tab(false)} aria-label="Manage brands">
          <Settings2 className="size-3.5" />
          Manage
        </button>
      </div>
      <NewBrandDialog open={newOpen} onOpenChange={setNewOpen} blocked={!canCreate} blockMessage={limitMessage} />
    </div>
  );
}
