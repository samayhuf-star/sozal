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
    <div className="mx-auto mt-16 max-w-3xl overflow-hidden rounded-[28px] bg-card shadow-[0_0_0_1px_#1e1d1c0f,0_2px_16px_rgba(0,0,0,0.04)]">
      <div className="flex items-center justify-between px-5 py-4">
        <div>
          <p className="text-xs text-muted-foreground">Northwind Studio</p>
          <p className="text-sm font-medium">This week</p>
        </div>
        <div className="flex rounded-full bg-secondary p-1 text-xs">
          <span className="rounded-full bg-background px-3 py-1">Week</span>
          <span className="px-3 py-1 text-muted-foreground">Month</span>
        </div>
      </div>
      <div className="grid grid-cols-5 gap-2 px-4 pb-5">
        {days.map((day, index) => (
          <div key={day} className="min-h-36 rounded-2xl bg-secondary/70 p-2">
            <p className="text-[11px] text-muted-foreground">{day}</p>
            <div className="mt-2 space-y-1.5">
              {posts
                .filter((post) => post.day === index)
                .map((post) => (
                  <div key={post.label} className={`rounded-xl px-2 py-1.5 text-[11px] ${post.failed ? "bg-[var(--rose-tile)]" : "bg-background"}`}>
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
