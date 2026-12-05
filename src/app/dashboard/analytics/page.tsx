import Link from "next/link";

import { requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { platformById } from "@/lib/platforms";

export default async function AnalyticsPage() {
  const user = await requireUser();
  const { current, scope } = await resolveWorkspace(user.id);
  if (!current) return null;
  const targets = await prisma.postTarget.findMany({
    where: { post: { workspaceId: { in: scope.map((member) => member.workspaceId) }, status: { in: ["PUBLISHED", "PARTIAL"] } } },
    include: { socialAccount: true, post: true },
  });
  const totals = targets.reduce(
    (sum, target) => ({
      likes: sum.likes + (target.likes ?? 0),
      comments: sum.comments + (target.comments ?? 0),
      views: sum.views + (target.views ?? 0),
      shares: sum.shares + (target.shares ?? 0),
    }),
    { likes: 0, comments: 0, views: 0, shares: 0 },
  );
  const byAccount = new Map<string, { label: string; views: number }>();
  for (const target of targets) {
    const key = target.socialAccountId;
    const currentRow = byAccount.get(key) ?? {
      label: `${platformById(target.socialAccount.platform)?.label} @${target.socialAccount.username}`,
      views: 0,
    };
    currentRow.views += target.views ?? 0;
    byAccount.set(key, currentRow);
  }
  const bars = Array.from(byAccount.values());
  const max = Math.max(1, ...bars.map((bar) => bar.views));

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-normal tracking-[-0.03em]">Analytics</h1>
        <p className="mt-1 text-sm text-muted-foreground">Likes, comments, views, and shares the networks reported for posts from this brand. If a network did not send a number, the cell stays blank.</p>
      </div>
      {targets.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">Publish a post to see likes, comments, views, and shares.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <Metric label="Views" value={totals.views} />
            <Metric label="Likes" value={totals.likes} />
            <Metric label="Comments" value={totals.comments} />
            <Metric label="Shares" value={totals.shares} />
          </div>
          <div className="rounded-2xl bg-card p-5 ring-1 ring-foreground/10">
            <h2 className="text-sm font-medium">Views by account</h2>
            <div className="mt-4 flex h-44 items-end gap-3">
              {bars.map((bar) => (
                <div key={bar.label} className="flex min-w-0 flex-1 flex-col justify-end gap-2">
                  <div className="w-full rounded-md bg-primary/80" style={{ height: `${Math.max(12, Math.round((bar.views / max) * 128))}px` }} />
                  <span className="w-full truncate text-center text-[11px] text-muted-foreground">{bar.label}</span>
                </div>
              ))}
            </div>
          </div>
          <ul className="divide-y divide-border rounded-2xl ring-1 ring-foreground/10">
            {targets.slice(0, 12).map((target) => (
              <li key={target.id}>
                <Link href={`/dashboard/posts/${target.postId}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-muted/40">
                  <span className="truncate">{target.post.caption.slice(0, 80)}</span>
                  <span className="shrink-0 text-muted-foreground">{target.views ?? "–"} views · {target.likes ?? "–"} likes</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl bg-card p-5 ring-1 ring-foreground/10">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold">{value.toLocaleString()}</p>
    </div>
  );
}
