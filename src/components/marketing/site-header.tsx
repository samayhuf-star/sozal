"use client";

import Link from "next/link";
import { Menu, X } from "lucide-react";
import { useEffect, useState } from "react";

import { BrandMark } from "@/components/brand-mark";
import { ThemeToggle } from "@/components/theme-toggle";
import { cueMascot } from "@/lib/mascot";

const links = [
  { href: "/#features", label: "Features" },
  { href: "/#pricing", label: "Pricing" },
];

export function SiteHeader() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <header className="sticky top-0 z-40 bg-background">
      <div className="mx-auto flex h-[61px] max-w-[1400px] items-center justify-between gap-2 px-4 sm:gap-4 sm:px-6">
        <BrandMark />
        <nav className="hidden items-center gap-1 md:flex">
          {links.map((link) => (
            <Link key={link.href} href={link.href} className="rounded-full px-3 py-1.5 text-sm font-medium text-foreground hover:bg-secondary">
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2 sm:gap-3">
          <ThemeToggle />
          <Link href="/login" className="hidden text-sm font-medium text-foreground sm:inline">
            Log in
          </Link>
          <Link
            href="/login"
            onMouseEnter={() => cueMascot("excited", 1600)}
            className="inline-flex h-[34px] shrink-0 items-center rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground hover:bg-[#35332f] sm:px-4 dark:hover:bg-[#e7e0d6]"
          >
            Start trial
          </Link>
          <button type="button" className="grid size-9 shrink-0 place-items-center md:hidden" aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen((value) => !value)}>
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </div>
      {open ? (
        <div className="fixed inset-0 z-50 flex flex-col bg-background md:hidden">
          <div className="flex h-[61px] items-center justify-between gap-2 px-4">
            <BrandMark />
            <div className="flex items-center gap-2">
              <Link href="/login" className="inline-flex h-[34px] items-center rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground">
                Start trial
              </Link>
              <button type="button" className="grid size-9 place-items-center" aria-label="Close menu" onClick={() => setOpen(false)}>
                <X className="size-5" />
              </button>
            </div>
          </div>
          <div className="px-6 py-8">
            <p className="text-lg text-foreground">Menu</p>
            <div className="mt-6 border-l border-border pl-4">
              {links.map((link) => (
                <Link key={link.href} href={link.href} onClick={() => setOpen(false)} className="block py-3 text-lg text-muted-foreground">
                  {link.label}
                </Link>
              ))}
              <Link href="/login" onClick={() => setOpen(false)} className="block py-3 text-lg text-muted-foreground">
                Log in
              </Link>
            </div>
          </div>
        </div>
      ) : null}
    </header>
  );
}
