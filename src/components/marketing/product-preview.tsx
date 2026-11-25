export function ProductPreview() {
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri"];
  const posts: { day: number; label: string; failed?: boolean }[] = [
    { day: 0, label: "Studio reel" },
    { day: 1, label: "Client launch" },
    { day: 1, label: "LinkedIn note" },
    { day: 2, label: "Carousel" },
    { day: 3, label: "Didn't publish", failed: true },
    { day: 4, label: "Draft notes" },
  ];

  return (
    <div className="mx-auto mt-10 max-w-3xl overflow-hidden rounded-[28px] bg-card shadow-[0_0_0_1px_#1e1d1c0f,0_2px_16px_rgba(0,0,0,0.04)] md:mt-16">
      <div className="flex items-center justify-between gap-3 px-4 py-4 sm:px-5">
        <div className="min-w-0 text-left">
          <p className="text-xs text-muted-foreground">Northwind Studio</p>
          <p className="text-sm font-medium">This week</p>
        </div>
        <div className="flex shrink-0 rounded-full bg-secondary p-1 text-xs">
          <span className="rounded-full bg-background px-3 py-1 whitespace-nowrap">Week</span>
          <span className="px-3 py-1 whitespace-nowrap text-muted-foreground">Month</span>
        </div>
      </div>
      <div className="space-y-3 px-4 pb-5 md:hidden">
        {days.map((day, index) => {
          const items = posts.filter((post) => post.day === index);
          return (
            <div key={day} className="flex items-start gap-3">
              <p className="w-9 shrink-0 pt-1.5 text-xs text-muted-foreground">{day}</p>
              <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                {items.map((post) => (
                  <span
                    key={post.label}
                    className={`inline-flex max-w-full items-center rounded-full px-3 py-1.5 text-xs whitespace-nowrap ${post.failed ? "bg-[var(--rose-tile)]" : "bg-secondary"}`}
                  >
                    {post.label}
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div className="hidden grid-cols-5 gap-2 px-4 pb-5 md:grid">
        {days.map((day, index) => (
          <div key={day} className="min-h-36 rounded-2xl bg-secondary/70 p-2">
            <p className="text-[11px] text-muted-foreground">{day}</p>
            <div className="mt-2 space-y-1.5">
              {posts
                .filter((post) => post.day === index)
                .map((post) => (
                  <div key={post.label} className={`rounded-xl px-2 py-1.5 text-[11px] whitespace-nowrap ${post.failed ? "bg-[var(--rose-tile)]" : "bg-background"}`}>
                    {post.label}
                  </div>
                ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
