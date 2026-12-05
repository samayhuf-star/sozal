/** What each network shares through Post for Me, shown beside thin rows on the Stats page. */
export const POST_METRIC_GAPS: Record<string, string> = {
  LINKEDIN: "LinkedIn shares post numbers only for company pages, not personal profiles.",
  BLUESKY: "Bluesky shares no view counts.",
};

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
