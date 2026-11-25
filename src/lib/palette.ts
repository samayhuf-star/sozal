export const PALETTES = [
  {
    id: "stripe",
    aliases: ["a", "stripe"],
    name: "Stripe",
    blurb: "Soft indigo",
    swatch: "oklch(0.55 0.16 277)",
  },
  {
    id: "editorial",
    aliases: ["b", "editorial"],
    name: "Editorial",
    blurb: "Ink and one accent",
    swatch: "oklch(0.55 0.2 27)",
  },
  {
    id: "warm",
    aliases: ["c", "warm"],
    name: "Warm",
    blurb: "Rounded and friendly",
    swatch: "oklch(0.66 0.13 48)",
  },
] as const;

export type PaletteId = (typeof PALETTES)[number]["id"];

export const PALETTE_KEY = "postly-palette";

export function paletteFromParam(value: string | null | undefined): PaletteId | null {
  if (!value) return null;
  const needle = value.trim().toLowerCase();
  return PALETTES.find((palette) => (palette.aliases as readonly string[]).includes(needle))?.id ?? null;
}
