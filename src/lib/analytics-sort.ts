import type { AnalyticsPost } from "@/lib/analytics";

/** Columns of the Analytics -> Posts table that can be sorted by clicking the header. */
export const POST_SORT_KEYS = ["post", "date", "views", "likes", "comments", "shares"] as const;
export type PostSortKey = (typeof POST_SORT_KEYS)[number];
export type SortDir = "asc" | "desc";

export const POST_SORT_LABELS: Record<PostSortKey, string> = {
  post: "Post",
  date: "Date",
  views: "Views",
  likes: "Likes",
  comments: "Comments",
  shares: "Shares",
};

/** First click on a column: A to Z for Post, newest first for Date, highest first for the numbers. */
export function defaultDir(key: PostSortKey): SortDir {
  return key === "post" ? "asc" : "desc";
}

export function parsePostSort(sort: string | undefined, dir: string | undefined): { key: PostSortKey; dir: SortDir } {
  const key: PostSortKey = (POST_SORT_KEYS as readonly string[]).includes(sort ?? "") ? (sort as PostSortKey) : "views";
  const d: SortDir = dir === "asc" || dir === "desc" ? dir : defaultDir(key);
  return { key, dir: d };
}

/** Direction a click on this column's header should apply next. */
export function nextDir(active: { key: PostSortKey; dir: SortDir }, key: PostSortKey): SortDir {
  if (active.key !== key) return defaultDir(key);
  return active.dir === "asc" ? "desc" : "asc";
}

const postText = (post: Pick<AnalyticsPost, "caption">) => (post.caption ?? "").trim();

/**
 * Sort posts by the given column and direction. Stable for ties (original order kept).
 * Posts with no date, no number ("n/a") or no text always go to the bottom, whichever direction is chosen.
 */
export function sortAnalyticsPosts<T extends AnalyticsPost>(posts: readonly T[], key: PostSortKey, dir: SortDir): T[] {
  const sign = dir === "asc" ? 1 : -1;
  const missing = (post: T): boolean => {
    if (key === "post") return postText(post) === "";
    if (key === "date") return !post.postedAt || Number.isNaN(post.postedAt.getTime());
    return post[key] === null || post[key] === undefined;
  };
  const compare = (a: T, b: T): number => {
    if (key === "post") return postText(a).localeCompare(postText(b), undefined, { sensitivity: "base", numeric: true });
    if (key === "date") return a.postedAt!.getTime() - b.postedAt!.getTime();
    return (a[key] as number) - (b[key] as number);
  };
  return posts
    .map((post, index) => ({ post, index }))
    .sort((a, b) => {
      const ma = missing(a.post);
      const mb = missing(b.post);
      if (ma || mb) return ma && mb ? a.index - b.index : ma ? 1 : -1;
      const c = compare(a.post, b.post) * sign;
      return c !== 0 ? c : a.index - b.index;
    })
    .map((entry) => entry.post);
}
