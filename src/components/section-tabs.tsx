"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type SectionTab = { href: string; label: string };

/** Top tab bar shared by the unified Publish and Analytics views. Each tab keeps its own plain URL. */
export function SectionTabs({ tabs, label }: { tabs: SectionTab[]; label: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="mb-5 flex gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1 shadow-card">
      {tabs.map((tab) => {
        const active = pathname === tab.href || pathname === `${tab.href}/`;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={`shrink-0 whitespace-nowrap rounded-lg px-4 py-1.5 text-[13px] font-medium transition-colors ${active ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-secondary"}`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
