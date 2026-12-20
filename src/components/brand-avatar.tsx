export function BrandAvatar({ name, logoUrl, size = "sm" }: { name: string; logoUrl?: string | null; size?: "xs" | "sm" | "md" | "lg" }) {
  const dim = size === "lg" ? "size-16 text-2xl" : size === "md" ? "size-10 text-sm" : size === "xs" ? "size-5 text-[10px]" : "size-7 text-xs";
  const initial = (name.trim()[0] || "B").toUpperCase();
  if (logoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={logoUrl} alt="" className={`${dim} shrink-0 rounded-full object-cover border border-border bg-secondary`} />
    );
  }
  return (
    <span className={`${dim} grid shrink-0 place-items-center rounded-full bg-secondary text-foreground font-medium`}>
      {initial}
    </span>
  );
}
