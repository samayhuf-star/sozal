/**
 * Taste profile for Content Autopilot: what this brand's owner likes and what its audience reacts to.
 * Pure functions only. The caller loads the posts and passes them in (see learning-data.ts).
 */

export type LearningTarget = {
  socialAccountId: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  /** True once the network's numbers were read for this target. */
  synced: boolean;
};

export type LearningPost = {
  id: string;
  title: string | null;
  caption: string;
  /** "GIF", "Reel", "Carousel" ... (see formatLabel). */
  kind: string;
  ownerRating: number | null;
  targets: LearningTarget[];
};

export type TasteExample = {
  id: string;
  title: string;
  caption: string;
  kind: string;
  rating: number | null;
  /** Engagement against the account's own average: 1 is average, 2 is twice as good. Null when no numbers. */
  engagement: number | null;
  /** -1 (avoid) to 1 (do more). Owner rating counts for 70%, numbers for 30%; numbers alone never pass 0.35. */
  score: number;
};

export type TasteProfile = {
  doMore: TasteExample[];
  avoid: TasteExample[];
  ratedCount: number;
  metricPostCount: number;
};

export const MAX_DO_MORE = 5;
export const MAX_AVOID = 4;
export const MAX_BLOCK_CHARS = 1800;
/** With fewer posts than this per account, "above average" is meaningless, so numbers alone never decide. */
export const MIN_METRIC_POSTS = 4;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** views + 5*likes + 10*comments + 10*shares, missing numbers count as 0. */
export function engagementRaw(target: Pick<LearningTarget, "views" | "likes" | "comments" | "shares">) {
  return (target.views ?? 0) + 5 * (target.likes ?? 0) + 10 * (target.comments ?? 0) + 10 * (target.shares ?? 0);
}

/** Short format name from a post's media. */
export function formatLabel(media: { kind: string; contentType: string }[]) {
  if (media.some((item) => item.kind === "VIDEO")) return "Reel";
  if (media.some((item) => item.contentType === "image/gif")) return "GIF";
  if (media.length > 1) return "Carousel";
  return media.length === 1 ? "Image" : "Text";
}

/**
 * Engagement per post as a multiple of each account's own average, so a small account is not drowned out by a big one.
 * Posts without any synced target are left out. A post on several accounts gets the mean of its ratios.
 */
export function engagementRatios(posts: LearningPost[]) {
  const perAccount = new Map<string, number[]>();
  for (const post of posts) {
    for (const target of post.targets) {
      if (!target.synced) continue;
      const list = perAccount.get(target.socialAccountId) ?? [];
      list.push(engagementRaw(target));
      perAccount.set(target.socialAccountId, list);
    }
  }
  const mean = new Map<string, { avg: number; n: number }>();
  for (const [account, values] of perAccount) mean.set(account, { avg: values.reduce((a, b) => a + b, 0) / values.length, n: values.length });

  const ratios = new Map<string, number>();
  for (const post of posts) {
    const parts: number[] = [];
    for (const target of post.targets) {
      if (!target.synced) continue;
      const stat = mean.get(target.socialAccountId);
      // An account with too few readings, or all zeros, says nothing about what is "better".
      if (!stat || stat.n < MIN_METRIC_POSTS || stat.avg <= 0) continue;
      parts.push(engagementRaw(target) / stat.avg);
    }
    if (parts.length) ratios.set(post.id, parts.reduce((a, b) => a + b, 0) / parts.length);
  }
  return ratios;
}

/** Map a ratio (1 = average) to -1..1: half as good is -0.5, twice as good is +0.5, 4x or more is +1. */
const ratioSignal = (ratio: number) => clamp(Math.log2(Math.max(ratio, 0.05)) / 2, -1, 1);

/** Owner rating to -1..1: 10 is +1, 1 is -1, 5.5 is neutral. */
const ratingSignal = (rating: number) => clamp((rating - 5.5) / 4.5, -1, 1);

export function buildTasteProfile(posts: LearningPost[]): TasteProfile {
  const ratios = engagementRatios(posts);
  const examples: TasteExample[] = [];
  let ratedCount = 0;

  for (const post of posts) {
    const rating = post.ownerRating != null && post.ownerRating >= 1 && post.ownerRating <= 10 ? post.ownerRating : null;
    const ratio = ratios.get(post.id) ?? null;
    if (rating == null && ratio == null) continue;
    if (rating != null) ratedCount += 1;
    const score = rating != null ? 0.7 * ratingSignal(rating) + (ratio != null ? 0.3 * ratioSignal(ratio) : 0) : 0.35 * ratioSignal(ratio as number);
    examples.push({
      id: post.id,
      title: (post.title ?? "").trim(),
      caption: post.caption.trim(),
      kind: post.kind,
      rating,
      engagement: ratio,
      score,
    });
  }

  // The owner's word decides: 8-10 is always "do more", 1-4 always "avoid". Unrated posts need clearly strong or weak numbers.
  const isDoMore = (e: TasteExample) => (e.rating != null ? e.rating >= 8 : (e.engagement ?? 0) >= 2);
  const isAvoid = (e: TasteExample) => (e.rating != null ? e.rating <= 4 : (e.engagement ?? 1) <= 0.4);

  return {
    doMore: examples.filter(isDoMore).sort((a, b) => b.score - a.score).slice(0, MAX_DO_MORE),
    avoid: examples.filter(isAvoid).sort((a, b) => a.score - b.score).slice(0, MAX_AVOID),
    ratedCount,
    metricPostCount: ratios.size,
  };
}

const clip = (text: string, max: number) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

/** One short line per example, used in the prompt and on the page. */
export function describeExample(example: TasteExample) {
  const name = clip(example.title || example.caption || "Untitled", 70);
  const why: string[] = [];
  if (example.rating != null) why.push(`you scored it ${example.rating}/10`);
  if (example.engagement != null) why.push(example.engagement >= 1 ? `${example.engagement.toFixed(1)}x its account's average engagement` : `only ${example.engagement.toFixed(1)}x its account's average engagement`);
  return `${example.kind}: "${name}" (${why.join(", ")})`;
}

/** The text block added to the writer's prompt. Empty when there is nothing to learn from. */
export function tasteBlock(profile: TasteProfile) {
  if (!profile.doMore.length && !profile.avoid.length) return "";
  const lines: string[] = ["What the owner and the audience have told us (learn from it, do not copy it):"];
  if (profile.doMore.length) {
    lines.push("Do more of this kind of post:");
    for (const item of profile.doMore) lines.push(`- ${describeExample(item)}${item.caption ? ` Caption started: ${clip(item.caption, 110)}` : ""}`);
  }
  if (profile.avoid.length) {
    lines.push("Avoid posts like these:");
    for (const item of profile.avoid) lines.push(`- ${describeExample(item)}${item.caption ? ` Caption started: ${clip(item.caption, 80)}` : ""}`);
  }
  lines.push("The owner's scores matter more than the numbers. Do not repeat these posts; reuse what made the good ones work.");
  const text = lines.join("\n");
  return text.length > MAX_BLOCK_CHARS ? `${text.slice(0, MAX_BLOCK_CHARS - 1)}…` : text;
}
