import { Layers } from "lucide-react";

/** Shown on pages that only make sense for one brand when the All brands tab is selected. */
export function PickBrand({ what }: { what: string }) {
  return (
    <div className="mx-auto mt-10 max-w-md rounded-2xl border border-border p-8 text-center">
      <Layers className="mx-auto size-6 text-muted-foreground" strokeWidth={1.5} />
      <h1 className="mt-3 text-xl font-semibold tracking-[-0.02em]">Pick a brand</h1>
      <p className="mt-2 text-sm text-muted-foreground">{what} belongs to one brand. Choose a brand tab at the top to continue.</p>
    </div>
  );
}
