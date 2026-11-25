"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PALETTES, PALETTE_KEY, paletteFromParam, type PaletteId } from "@/lib/palette";

export function applyPalette(id: PaletteId) {
  document.documentElement.dataset.palette = id;
  localStorage.setItem(PALETTE_KEY, id);
  const url = new URL(window.location.href);
  url.searchParams.set("theme", id);
  window.history.replaceState(null, "", url);
}

export function ThemePicker({ compact = false }: { compact?: boolean }) {
  const [palette, setPalette] = useState<PaletteId>("stripe");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const current = paletteFromParam(document.documentElement.dataset.palette) ?? "stripe";
    setPalette(current);
  }, []);

  function choose(id: PaletteId) {
    applyPalette(id);
    setPalette(id);
    setOpen(false);
  }

  const active = PALETTES.find((item) => item.id === palette) ?? PALETTES[0];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size={compact ? "icon" : "sm"} aria-label={`Theme: ${active.name}`}>
          <span className="size-3.5 rounded-full ring-1 ring-foreground/20" style={{ background: active.swatch }} />
          {compact ? null : <span className="ml-1.5">{active.name}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 gap-1 p-2">
        <p className="px-2 py-1 text-xs text-muted-foreground">Choose a look. Light and dark are a separate switch.</p>
        {PALETTES.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => choose(item.id)}
            className={`flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-muted ${item.id === palette ? "bg-muted" : ""}`}
          >
            <span className="size-4 shrink-0 rounded-full ring-1 ring-foreground/15" style={{ background: item.swatch }} />
            <span>
              <span className="block text-sm font-medium">{item.name}</span>
              <span className="block text-xs text-muted-foreground">{item.blurb}</span>
            </span>
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
