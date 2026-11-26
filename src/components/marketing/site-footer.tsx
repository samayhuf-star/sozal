import Link from "next/link";

import { APP_NAME } from "@/lib/brand";
import { ENTITY_NAME, ENTITY_PLACE, SUPPORT_EMAIL } from "@/lib/site";

const columns = [
  {
    label: "Product",
    links: [
      { href: "/features", label: "Features" },
      { href: "/pricing", label: "Pricing" },
      { href: "/changelog", label: "Changelog" },
      { href: "/security", label: "Security" },
      { href: "/login", label: "Start trial" },
    ],
  },
  {
    label: "Company",
    links: [
      { href: "/about", label: "About" },
      { href: "/contact", label: "Contact" },
      { href: "/blog", label: "Blog" },
    ],
  },
  {
    label: "Resources",
    links: [
      { href: "/blog", label: "Scheduling notes" },
      { href: "/blog/write-the-week-on-sunday", label: "Write the week on Sunday" },
      { href: "/blog/one-caption-then-the-exceptions", label: "One caption, then the exceptions" },
      { href: "/changelog", label: "What changed" },
    ],
  },
  {
    label: "Legal",
    links: [
      { href: "/privacy", label: "Privacy" },
      { href: "/terms", label: "Terms" },
      { href: "/refund", label: "Refunds" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer>
      <div className="mx-auto grid max-w-[1400px] gap-10 px-4 py-14 sm:grid-cols-2 sm:px-6 lg:grid-cols-[1.2fr_1fr_1fr_1fr_1fr]">
        <div>
          <p className="text-sm font-medium text-foreground">{APP_NAME}</p>
          <p className="mt-3 max-w-xs text-sm leading-6 text-muted-foreground">One calendar for every brand.</p>
        </div>
        {columns.map((column) => (
          <div key={column.label}>
            <p className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{column.label}</p>
            <div className="mt-4 flex flex-col gap-2 text-sm">
              {column.links.map((link) => (
                <Link key={link.href + link.label} href={link.href} className="text-foreground hover:text-muted-foreground">
                  {link.label}
                </Link>
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="mx-auto max-w-[1400px] px-4 pb-10 text-[11px] leading-5 tracking-[0.04em] text-muted-foreground uppercase sm:px-6">
        {ENTITY_NAME} · {ENTITY_PLACE} · <a className="normal-case tracking-normal" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
      </p>
    </footer>
  );
}
