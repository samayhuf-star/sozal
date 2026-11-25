import Link from "next/link";

import { APP_NAME } from "@/lib/brand";

export function BrandMark({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2 text-sm font-semibold tracking-tight">
      <span className="grid size-7 place-items-center rounded-md bg-primary text-xs text-primary-foreground">S</span>
      {APP_NAME}
    </Link>
  );
}
