import Link from "next/link";

import { APP_NAME } from "@/lib/brand";

export function BrandMark({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2 text-sm font-semibold tracking-tight text-foreground">
      <span className="grid size-6 place-items-center rounded-md bg-[linear-gradient(135deg,#FF5A1F_0%,#FB923C_100%)] text-[11px] font-bold text-white shadow-[0_1px_2px_rgba(255,90,31,0.35)]">S</span>
      {APP_NAME}
    </Link>
  );
}
