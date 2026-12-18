import { Info } from "lucide-react";
import Link from "next/link";

import { fmtDate, type ChannelData, type ScheduledItem } from "@/components/channel/types";

function List({ items, empty, dated }: { items: ScheduledItem[]; empty: string; dated: boolean }) {
  if (items.length === 0) return <p className="rounded-xl border border-border bg-card p-4 text-sm text-ink-secondary">{empty}</p>;
  return (
    <ul className="divide-y divide-border rounded-xl border border-border bg-card">
      {items.map((item) => (
        <li key={item.id} className="flex flex-wrap items-center gap-2 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-foreground">{item.title}</p>
            <p className="text-xs text-ink-secondary">{dated && item.scheduledAt ? new Date(item.scheduledAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) : item.scheduledAt ? `Date passed: ${fmtDate(item.scheduledAt)}` : "No date set"}</p>
          </div>
          <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${dated ? "border-primary/30 bg-primary/10 text-primary" : "border-border bg-secondary text-ink-secondary"}`}>{dated ? "Scheduled" : "Draft"}</span>
        </li>
      ))}
    </ul>
  );
}

export function ScheduleTab({ data }: { data: ChannelData }) {
  const { schedule } = data;
  return (
    <div className="space-y-6">
      <div className="flex gap-3 rounded-xl border border-border bg-card p-4 text-sm leading-6 text-ink-secondary">
        <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <p>
          This list shows YouTube posts scheduled <strong className="text-foreground">in Sozal</strong>. Videos scheduled directly in YouTube Studio are not visible here, because that needs a YouTube Data API key or a Google OAuth connection, which is not configured yet
          {schedule.hasYouTubeApiKey ? " (an API key is set, but it only reads public data)" : ""}.
        </p>
      </div>
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-foreground">Upcoming scheduled ({schedule.upcoming.length})</h2>
          <Link href="/dashboard" className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary-hover">Schedule a new video</Link>
        </div>
        <List items={schedule.upcoming} dated empty="Nothing scheduled for YouTube in Sozal." />
      </section>
      <section>
        <h2 className="mb-2 text-sm font-semibold text-foreground">Drafts without a date ({schedule.undatedDrafts.length})</h2>
        <p className="mb-2 text-xs text-muted-foreground">These are saved drafts. They will not publish until you give them a date.</p>
        <List items={schedule.undatedDrafts} dated={false} empty="No undated YouTube drafts." />
      </section>
    </div>
  );
}
