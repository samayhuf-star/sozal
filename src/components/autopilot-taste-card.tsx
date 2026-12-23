import Link from "next/link";

import { describeExample, type TasteProfile } from "@/lib/autopilot/learning";

/** "What works" for this brand, in plain words. Shows only what the owner scored and what the networks reported. */
export function AutopilotTasteCard({ brand, profile }: { brand: string; profile: TasteProfile }) {
  const empty = profile.doMore.length === 0 && profile.avoid.length === 0;
  return (
    <section aria-labelledby="taste-heading" className="mb-6 rounded-xl border border-border bg-card p-4 shadow-card">
      <h2 id="taste-heading" className="text-base font-semibold tracking-[-0.01em]">What works for {brand}</h2>
      {empty ? (
        <p className="mt-2 text-sm text-muted-foreground">
          Nothing to learn from yet. Score your posts from 1 to 10 in the{" "}
          <Link href="/dashboard" className="underline">Queue</Link> or{" "}
          <Link href="/dashboard/history" className="underline">Post history</Link>, and once published posts have views and likes, Autopilot will use both to write better posts.
        </p>
      ) : (
        <>
          <p className="mt-1 text-sm text-muted-foreground">
            Autopilot reads this before it writes. Your scores count more than the numbers. Learning from {profile.ratedCount} scored {profile.ratedCount === 1 ? "post" : "posts"} and {profile.metricPostCount} {profile.metricPostCount === 1 ? "post" : "posts"} with network numbers.
          </p>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div>
              <h3 className="text-sm font-medium">More of this</h3>
              {profile.doMore.length ? (
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
                  {profile.doMore.map((item) => <li key={item.id}><Link href={`/dashboard/posts/${item.id}`} className="hover:underline">{describeExample(item)}</Link></li>)}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-muted-foreground">No clear favourites yet. A score of 8 or more marks one.</p>
              )}
            </div>
            <div>
              <h3 className="text-sm font-medium">Less of this</h3>
              {profile.avoid.length ? (
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
                  {profile.avoid.map((item) => <li key={item.id}><Link href={`/dashboard/posts/${item.id}`} className="hover:underline">{describeExample(item)}</Link></li>)}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-muted-foreground">Nothing marked to avoid yet. A score of 4 or less marks one.</p>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
