import { SHOW_SOCIAL_PROOF, socialProof } from "@/lib/marketing";

export function SocialProof() {
  if (!SHOW_SOCIAL_PROOF) return null;
  if (socialProof.logos.length === 0 && socialProof.quotes.length === 0) return null;

  return (
    <section className="reveal border-y border-border bg-card">
      <div className="mx-auto max-w-6xl px-6 py-14">
        <p className="text-sm font-medium text-primary">Teams already on the calendar</p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight">Brands that schedule with Sozal.</h2>
        {socialProof.logos.length > 0 ? (
          <ul className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-4">
            {socialProof.logos.map((logo) => (
              <li key={logo.name} className="grid h-20 place-items-center rounded-xl border border-border bg-card shadow-card text-sm font-medium">
                {logo.name}
              </li>
            ))}
          </ul>
        ) : null}
        {socialProof.quotes.length > 0 ? (
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            {socialProof.quotes.map((item) => (
              <figure key={item.name} className="rounded-xl border border-border bg-card shadow-card p-5">
                <blockquote className="text-sm leading-6">{item.quote}</blockquote>
                <figcaption className="mt-3 text-xs text-muted-foreground">{item.name} · {item.role}</figcaption>
              </figure>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
