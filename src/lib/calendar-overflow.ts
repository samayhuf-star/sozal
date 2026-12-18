/** Max chips shown in a calendar day cell: 3 on desktop (md+), 2 on mobile. */
export const DESKTOP_CHIP_LIMIT = 3;
export const MOBILE_CHIP_LIMIT = 2;

export function visibleChipLimit(isDesktop: boolean): 3 | 2 {
  return isDesktop ? DESKTOP_CHIP_LIMIT : MOBILE_CHIP_LIMIT;
}

/** Splits a day's posts into the chips that fit and how many are hidden behind "+N more". */
export function splitDayPosts<T>(posts: readonly T[], limit: number): { visible: T[]; hiddenCount: number } {
  const max = Math.max(0, Math.floor(limit));
  const visible = posts.slice(0, max);
  return { visible, hiddenCount: posts.length - visible.length };
}

/**
 * Viewport-independent layout so server and client render identical markup.
 * `chips` is the desktop list (up to 3). Chips at index >= `mobileVisible` are hidden below md with CSS.
 */
export function responsiveDaySplit<T>(posts: readonly T[]) {
  const desktop = splitDayPosts(posts, visibleChipLimit(true));
  const mobile = splitDayPosts(posts, visibleChipLimit(false));
  return { chips: desktop.visible, desktopHidden: desktop.hiddenCount, mobileHidden: mobile.hiddenCount, mobileVisible: mobile.visible.length };
}

/** "Fri, Dec 18" from a YYYY-MM-DD day key (no timezone shift). */
export function formatDayHeading(key: string): string {
  const [year, month, day] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric" }).format(new Date(Date.UTC(year, month - 1, day)));
}

export function postCountLabel(count: number): string {
  return `${count} ${count === 1 ? "post" : "posts"}`;
}

export function moreLabel(hidden: number, heading: string): string {
  return `See ${hidden} more ${hidden === 1 ? "post" : "posts"} on ${heading}`;
}
