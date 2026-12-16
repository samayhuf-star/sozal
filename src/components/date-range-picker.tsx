import Link from "next/link";

import { RANGE_KEYS, RANGE_LABELS, rangeQuery, type DateRange } from "@/lib/date-range";

/**
 * Range chips + custom start/end dates. Plain links and a GET form, so it works without JS.
 * `extra` keeps other query params (e.g. sort) when switching ranges.
 */
export function DateRangePicker({ range, basePath, extra }: { range: DateRange; basePath: string; extra?: Record<string, string | undefined> }) {
  const presets = RANGE_KEYS.filter((key) => key !== "custom");
  return (
    <div className="space-y-2">
      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0" role="tablist" aria-label="Date range">
        {presets.map((key) => (
          <Link
            key={key}
            role="tab"
            aria-selected={range.key === key}
            href={`${basePath}?${rangeQuery({ key }, extra)}`}
            className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] ${range.key === key ? "bg-foreground font-medium text-background" : "bg-secondary text-muted-foreground hover:text-foreground"}`}
          >
            {RANGE_LABELS[key]}
          </Link>
        ))}
        <Link
          role="tab"
          aria-selected={range.key === "custom"}
          href={`${basePath}?${rangeQuery({ key: "custom", from: range.from, to: range.to }, extra)}`}
          className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] ${range.key === "custom" ? "bg-foreground font-medium text-background" : "bg-secondary text-muted-foreground hover:text-foreground"}`}
        >
          Custom
        </Link>
      </div>
      {range.key === "custom" || range.error ? (
        <form action={basePath} method="get" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="range" value="custom" />
          {Object.entries(extra ?? {}).map(([key, value]) => (value ? <input key={key} type="hidden" name={key} value={value} /> : null))}
          <label className="grid gap-1 text-[12px] text-muted-foreground">
            Start
            <input type="date" name="from" defaultValue={range.from} required className="h-9 rounded-full border border-input bg-background px-3 text-sm text-foreground" />
          </label>
          <label className="grid gap-1 text-[12px] text-muted-foreground">
            End
            <input type="date" name="to" defaultValue={range.to} required className="h-9 rounded-full border border-input bg-background px-3 text-sm text-foreground" />
          </label>
          <button type="submit" className="h-9 rounded-full bg-primary px-4 text-sm text-primary-foreground">Apply</button>
        </form>
      ) : null}
      {range.error ? <p className="text-[13px] text-destructive">{range.error} Showing the last 7 days instead.</p> : null}
      <p className="text-[12px] text-muted-foreground">
        {range.label} · {range.from === range.to ? range.from : `${range.from} to ${range.to}`} ({range.timeZone})
      </p>
    </div>
  );
}
