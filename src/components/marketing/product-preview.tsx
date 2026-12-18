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
    <div className="mx-auto mt-10 max-w-3xl overflow-hidden rounded-2xl border border-border bg-card shadow-[0_30px_60px_-20px_rgba(10,37,64,0.18),0_12px_24px_-12px_rgba(10,37,64,0.12)] md:mt-16">
      <div className="bg-accent-bar h-1" aria-hidden="true" />
      <div className="flex items-center justify-between gap-3 border-b border-divider px-4 py-4 sm:px-5">
        <div className="min-w-0 text-left">
          <p className="text-xs text-muted-foreground">Northwind Studio</p>
          <p className="text-sm font-medium">This week</p>
        </div>
        <div className="flex shrink-0 rounded-full border border-border bg-secondary p-0.5 text-xs">
          <span className="rounded-full bg-card px-3 py-1 font-medium whitespace-nowrap shadow-[0_1px_2px_rgba(10,37,64,0.08)]">Week</span>
          <span className="px-3 py-1 whitespace-nowrap text-muted-foreground">Month</span>
        </div>
      </div>
      <div className="space-y-3 px-4 py-5 md:hidden">
        {days.map((day, index) => {
          const items = posts.filter((post) => post.day === index);
          return (
            <div key={day} className="flex items-start gap-3">
              <p className="w-9 shrink-0 pt-1.5 text-xs text-muted-foreground">{day}</p>
              <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                {items.map((post) => (
                  <span
                    key={post.label}
                    className={`inline-flex max-w-full items-center rounded-full px-3 py-1.5 text-xs whitespace-nowrap ${post.failed ? "bg-danger-soft text-danger-ink" : "border border-border bg-secondary"}`}
                  >
                    {post.label}
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div className="hidden grid-cols-5 gap-2 px-4 py-5 md:grid">
        {days.map((day, index) => (
          <div key={day} className="min-h-36 rounded-xl border border-divider bg-muted p-2">
            <p className="text-[11px] font-medium text-muted-foreground">{day}</p>
            <div className="mt-2 space-y-1.5">
              {posts
                .filter((post) => post.day === index)
                .map((post) => (
                  <div key={post.label} className={`rounded-xl px-2 py-1.5 text-[11px] whitespace-nowrap ${post.failed ? "bg-danger-soft text-danger-ink" : "border border-border bg-card shadow-[0_1px_2px_rgba(10,37,64,0.05)]"}`}>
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
