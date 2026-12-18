/** What each network shares through Post for Me, shown beside thin rows on the Stats page. */
export const POST_METRIC_GAPS: Record<string, string> = {
  LINKEDIN: "LinkedIn shares post numbers only for company pages, not personal profiles.",
  BLUESKY: "Bluesky shares no view counts.",
};

/** Short reason shown in a tooltip when a connected network sends no number for a metric. */
export const METRIC_GAP_REASON: Record<string, string> = {
  LINKEDIN: "LinkedIn gives post numbers through its API only for company pages. Personal profiles have no analytics API.",
  X: "X per-post numbers are synced from Post for Me. If this is blank, X returned no number for these posts. X follower counts need X's own paid API.",
  BLUESKY: "Bluesky's API has likes, replies and reposts but no view counts.",
  INSTAGRAM: "Instagram only reports some numbers for business/creator accounts.",
  THREADS: "Threads reports numbers only for posts it can still find.",
  PINTEREST: "Pinterest returned these pins through Post for Me without any analytics numbers.",
  FACEBOOK: "Facebook only reports some numbers for pages.",
};

/** Paid options for X numbers. Documentation only: nothing here is wired up. */
export const X_PAID_OPTIONS = [
  { name: "X API Basic", price: "about $200/month", note: "Post and user lookups with follower counts and public post metrics, low monthly limits." },
  { name: "X API Pro", price: "about $5,000/month", note: "Higher limits and full-archive search." },
] as const;

export type StoredPost = {
  id: string;
  url: string | null;
  caption: string;
  postedAt: string | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
};

export const METRICS = ["views", "likes", "comments", "shares"] as const;
export type Metric = (typeof METRICS)[number];
