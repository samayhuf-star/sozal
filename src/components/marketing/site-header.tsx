"use client";

import Link from "next/link";
import { ChevronDown, Menu, X } from "lucide-react";
import { useEffect, useState } from "react";

import { BrandMark } from "@/components/brand-mark";
import { ThemeToggle } from "@/components/theme-toggle";
import { cueMascot } from "@/lib/mascot";
import { NAV_GROUPS } from "@/lib/site";

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur-md supports-[backdrop-filter]:bg-background/75">
      <div className="mx-auto flex h-[61px] max-w-[1400px] items-center justify-between gap-2 px-4 sm:gap-4 sm:px-6">
        <BrandMark />
        <nav className="hidden items-center gap-1 md:flex">
          {NAV_GROUPS.map((group) => (
            <div
              key={group.label}
              className="relative"
              onMouseEnter={() => setMenu(group.label)}
              onMouseLeave={() => setMenu((current) => (current === group.label ? null : current))}
            >
              <button
                type="button"
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-medium ${menu === group.label ? "bg-secondary text-foreground" : "text-ink-secondary hover:bg-secondary hover:text-foreground"}`}
                aria-expanded={menu === group.label}
                onClick={() => setMenu((current) => (current === group.label ? null : group.label))}
              >
                {group.label}
                <ChevronDown className="size-3.5" />
              </button>
              {menu === group.label ? (
                <div className="absolute top-full left-0 z-50 w-52 pt-2">
                  <div className="rounded-xl border border-border bg-popover p-1.5 shadow-float">
                    {group.links.map((link) => (
                      <Link key={link.href} href={link.href} className="block rounded-lg px-3 py-2 text-sm text-foreground hover:bg-secondary" onClick={() => setMenu(null)}>
                        {link.label}
                      </Link>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ))}
        </nav>
        <div className="flex items-center gap-2 sm:gap-3">
          <ThemeToggle />
          <Link href="/login" className="hidden text-sm font-medium text-ink-secondary transition-colors hover:text-foreground md:inline">
            Log in
          </Link>
          <Link
            href="/login"
            onMouseEnter={() => cueMascot("excited", 1600)}
            className="inline-flex h-[34px] shrink-0 items-center rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-primary-hover active:bg-primary-active sm:px-4"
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
          <div className="flex h-[61px] shrink-0 items-center justify-between gap-2 px-4">
            <BrandMark />
            <div className="flex items-center gap-2">
              <Link href="/login" onClick={() => setOpen(false)} className="inline-flex h-[34px] items-center rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground">
                Start trial
              </Link>
              <button type="button" className="grid size-9 place-items-center" aria-label="Close menu" onClick={() => setOpen(false)}>
                <X className="size-5" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto px-6 py-6">
            {NAV_GROUPS.map((group) => (
              <section key={group.label} className="mb-8">
                <p className="text-lg text-foreground">{group.label}</p>
                <div className="mt-3 border-l border-border pl-4">
                  {group.links.map((link) => (
                    <Link key={link.href} href={link.href} onClick={() => setOpen(false)} className="block py-2.5 text-base text-muted-foreground">
                      {link.label}
                    </Link>
                  ))}
                </div>
              </section>
            ))}
            <div className="flex flex-wrap gap-3 pt-2 pb-10">
              <Link href="/login" onClick={() => setOpen(false)} className="inline-flex h-[46px] items-center rounded-full border border-border bg-card px-6 text-[15px] font-medium text-foreground">
                Log in
              </Link>
              <Link href="/login" onClick={() => setOpen(false)} className="inline-flex h-[46px] items-center rounded-full bg-primary px-6 text-[15px] font-medium text-primary-foreground">
                Start trial
              </Link>
            </div>
          </div>
        </div>
      ) : null}
    </header>
  );
}
