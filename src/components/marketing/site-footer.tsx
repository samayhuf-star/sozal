import Link from "next/link";

import { APP_NAME } from "@/lib/brand";

export function SiteFooter() {
  return (
    <footer>
      <div className="mx-auto grid max-w-[1400px] gap-10 px-4 py-14 sm:grid-cols-[1.2fr_1fr_1fr] sm:px-6">
        <p className="text-sm font-medium text-foreground">{APP_NAME}</p>
        <div>
          <p className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Product</p>
          <div className="mt-4 flex flex-col gap-2 text-sm">
            <Link href="/#features">Features</Link>
            <Link href="/#pricing">Pricing</Link>
            <Link href="/login">Start trial</Link>
          </div>
        </div>
        <div>
          <p className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Company</p>
          <div className="mt-4 flex flex-col gap-2 text-sm">
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/contact">Contact</Link>
          </div>
        </div>
      </div>
      <p className="mx-auto max-w-[1400px] px-4 pb-10 text-[11px] tracking-[0.06em] text-muted-foreground uppercase sm:px-6">One calendar for every brand</p>
    </footer>
  );
}
