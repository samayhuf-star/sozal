export function ProductPreview() {
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri"];
  const posts = [
    { day: 0, label: "Studio reel", tone: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200" },
    { day: 1, label: "Client launch", tone: "bg-sky-500/15 text-sky-800 dark:text-sky-200" },
    { day: 2, label: "Carousel", tone: "bg-sky-500/15 text-sky-800 dark:text-sky-200" },
    { day: 3, label: "Didn't publish", tone: "bg-rose-500/15 text-rose-800 dark:text-rose-200" },
    { day: 4, label: "Draft notes", tone: "bg-muted text-muted-foreground" },
  ];
  return (
    <div className="overflow-hidden rounded-2xl bg-card ring-1 ring-foreground/10 shadow-sm">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div>
          <p className="text-xs text-muted-foreground">Northwind Studio</p>
          <p className="text-sm font-medium">This week</p>
        </div>
        <div className="flex gap-1 text-xs">
          <span className="rounded-md bg-primary px-2 py-1 text-primary-foreground">Week</span>
          <span className="rounded-md px-2 py-1 text-muted-foreground">Month</span>
        </div>
      </div>
      <div className="grid grid-cols-5 gap-px bg-border">
        {days.map((day, index) => (
          <div key={day} className="min-h-48 bg-background p-2">
            <p className="text-[11px] text-muted-foreground">{day}</p>
            <div className="mt-2 space-y-1.5">
              {posts
                .filter((post) => post.day === index)
                .map((post) => (
                  <div key={post.label} className={`rounded-md px-2 py-1.5 text-[11px] font-medium ${post.tone}`}>
                    {post.label}
                  </div>
                ))}
              {index === 1 ? (
                <div className="rounded-md bg-emerald-500/15 px-2 py-1.5 text-[11px] font-medium text-emerald-800 dark:text-emerald-200">
                  LinkedIn note
                </div>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
