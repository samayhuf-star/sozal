import Link from "next/link";

import { APP_NAME } from "@/lib/brand";

export function SiteFooter() {
  return (
    <footer className="border-t border-border">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-6 py-8 text-sm text-muted-foreground">
        <p className="font-medium text-foreground">{APP_NAME}</p>
        <Link className="hover:text-foreground" href="/privacy">Privacy</Link>
        <Link className="hover:text-foreground" href="/terms">Terms</Link>
        <Link className="hover:text-foreground" href="/contact">Contact</Link>
      </div>
    </footer>
  );
}
