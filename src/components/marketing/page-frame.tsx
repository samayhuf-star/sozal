import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";

export function PageFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-full flex-col">
      <SiteHeader />
      <main id="main" tabIndex={-1} className="flex-1 outline-none">{children}</main>
      <SiteFooter />
    </div>
  );
}

export function PageIntro({ eyebrow, title, sub }: { eyebrow?: string; title: string; sub: string }) {
  return (
    <header className="mx-auto max-w-[1400px] px-4 pt-14 pb-8 sm:px-6 sm:pt-24 sm:pb-12">
      {eyebrow ? <p className="text-sm text-muted-foreground">{eyebrow}</p> : null}
      <h1 className="mt-2 max-w-3xl text-[34px] leading-[1.15] font-semibold tracking-[-0.02em] text-balance sm:text-5xl sm:leading-[1.15]">{title}</h1>
      <p className="mt-4 max-w-xl text-base leading-relaxed text-muted-foreground">{sub}</p>
    </header>
  );
}
