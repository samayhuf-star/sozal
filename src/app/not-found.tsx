import Link from "next/link";
import { Compass } from "lucide-react";

export default function NotFound() {
  return (
    <main id="main" tabIndex={-1} className="grid min-h-[70vh] place-items-center px-4 py-10">
      <div className="w-full max-w-lg rounded-xl border border-border bg-card shadow-card px-6 py-12 text-center">
        <span className="mx-auto mb-4 grid size-11 place-items-center rounded-xl border border-brand-300 bg-brand-50 text-primary">
          <Compass className="size-5" strokeWidth={1.75} />
        </span>
        <p className="text-sm font-medium text-primary tabular-nums">404</p>
        <h1 className="mt-1 text-[24px] font-semibold tracking-[-0.02em]">We couldn&apos;t find that page</h1>
        <p className="mx-auto mt-2 max-w-sm text-sm text-muted-foreground">The link may be old, or the post or brand was deleted. Check the address or head back.</p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <Link href="/dashboard" className="inline-flex h-10 items-center rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary-hover">Go to Queue</Link>
          <Link href="/" className="inline-flex h-10 items-center rounded-full border border-border bg-card px-5 text-sm font-medium hover:border-border-strong">Home</Link>
        </div>
      </div>
    </main>
  );
}
