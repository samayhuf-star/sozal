/** Parse a post from Post for Me's API response with nested public_metrics support. */
import { firstNumber, textOf } from "./live-helpers";

export function feedPost(value: unknown, index: number): { 
  id: string; 
  url: string | null; 
  caption: string; 
  postedAt: string | null; 
  metrics: { views: number | null; likes: number | null; comments: number | null; shares: number | null; } 
} | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const info = record.post_info && typeof record.post_info === "object" ? (record.post_info as Record<string, unknown>) : {};
  const metrics = record.metrics && typeof record.metrics === "object" ? (record.metrics as Record<string, unknown>) : {};
  const url = textOf(record, ["platform_url", "url", "permalink"]) ?? textOf(info, ["url", "platform_url", "permalink"]);
  const id = textOf(record, ["platform_post_id", "id", "post_id"]) ?? textOf(info, ["id", "platform_post_id"]) ?? url ?? `row-${index}`;
  const pubMetrics = (metrics.public_metrics && typeof metrics.public_metrics === "object" ? (metrics.public_metrics as Record<string, unknown>) : {}) as Record<string, unknown>;
  const flatViews = firstNumber(metrics, ["views", "video_views", "impressions", "media_views", "plays", "impression_count", "view_count"]);
  const flatLikes = firstNumber(metrics, ["likes", "like_count", "reactions_like", "favorite_count", "reactions"]);
  const flatComments = firstNumber(metrics, ["comments", "comment_count", "replies", "reply_count"]);
  const flatShares = firstNumber(metrics, ["shares", "share_count", "reposts", "repost_count", "retweets", "retweet_count", "quotes"]);
  const pubViews = firstNumber(pubMetrics, ["impression_count", "views", "view_count"]);
  const pubLikes = firstNumber(pubMetrics, ["like_count", "reactions_like", "favorite_count", "reactions"]);
  const pubComments = firstNumber(pubMetrics, ["reply_count", "comments", "comment_count", "replies"]);
  const pubRetweets = firstNumber(pubMetrics, ["retweet_count", "repost_count", "reposts"]);
  const pubQuotes = firstNumber(pubMetrics, ["quote_count", "quotes"]);
  let pubShares: number | null = null;
  if (pubRetweets !== null || pubQuotes !== null) {
    pubShares = (pubRetweets ?? 0) + (pubQuotes ?? 0);
  }
  return {
    id,
    url,
    caption: (textOf(record, ["caption", "text", "title", "description"]) ?? "").slice(0, 140),
    postedAt: textOf(record, ["posted_at", "published_at", "created_at", "timestamp"]) ?? textOf(info, ["posted_at", "published_at", "created_at"]),
    metrics: {
      views: flatViews ?? pubViews,
      likes: flatLikes ?? pubLikes,
      comments: flatComments ?? pubComments,
      shares: flatShares ?? pubShares,
    },
  };
}
