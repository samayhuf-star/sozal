/**
 * Posting limits from CEO Bot. Pure rules, no database, so every path can be tested without a server.
 * Anything this file cannot read or understand means "do not send".
 */

export type Rules = {
  requireApproval: true;
  maxPostsPerAccountPerDay: number;
  minGapMs: number;
  startMinute: number;
  endMinute: number;
  utcOffsetMinutes: number;
  windowLabel: string;
  blockedTerms: string[];
};

export type BlockCode = "RULES_UNREADABLE" | "HISTORY_UNREADABLE" | "NOT_APPROVED" | "OUTSIDE_HOURS" | "DAILY_LIMIT" | "TOO_SOON" | "BLOCKED_BRAND" | "POST_NOT_FOUND" | "NO_ACCOUNTS";

export type Decision = { ok: true } | { ok: false; code: BlockCode; reason: string };

const block = (code: BlockCode, reason: string): Decision => ({ ok: false, code, reason });

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function num(value: unknown, min: number, max: number): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : null;
}

/** Returns null when anything is missing or out of range. The caller must then refuse to send. */
export function parseRules(raw: unknown): Rules | null {
  if (!isObject(raw) || raw.requireApproval !== true) return null;
  const perDay = num(raw.maxPostsPerAccountPerDay, 0, 100);
  const gapHours = num(raw.minHoursBetweenPostsPerAccount, 0, 24 * 30);
  const window = raw.sendWindow;
  if (perDay === null || gapHours === null || !isObject(window)) return null;
  const start = num(window.startHour, 0, 24);
  const end = num(window.endHour, 0, 24);
  const offset = num(window.utcOffsetMinutes, -720, 840);
  if (start === null || end === null || offset === null || end <= start) return null;
  const terms = raw.blockedBrandTerms;
  if (!Array.isArray(terms) || terms.length === 0 || !terms.every((term) => typeof term === "string" && term.trim().length > 0)) return null;
  return {
    requireApproval: true,
    maxPostsPerAccountPerDay: Math.floor(perDay),
    minGapMs: gapHours * 3_600_000,
    startMinute: Math.round(start * 60),
    endMinute: Math.round(end * 60),
    utcOffsetMinutes: offset,
    windowLabel: typeof window.label === "string" ? window.label : "local time",
    blockedTerms: terms as string[],
  };
}

/** "CryptoGold", "crypto gold", "Crypto-Gold" and "CRYPTO_GOLD" all match. */
function squash(text: string) {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

export function mentionsBlockedTerm(text: string | null | undefined, terms: string[]) {
  if (!text) return false;
  const squashed = squash(text);
  return terms.some((term) => squashed.includes(squash(term)));
}

function localParts(at: Date, offsetMinutes: number) {
  const shifted = new Date(at.getTime() + offsetMinutes * 60_000);
  return { day: shifted.toISOString().slice(0, 10), minute: shifted.getUTCHours() * 60 + shifted.getUTCMinutes() };
}

export type PostFacts = {
  approvedAt: Date | null;
  caption: string;
  title?: string | null;
  brandName: string;
  brandSlug: string;
  /** One entry per Post for Me account the send would reach. */
  accounts: { id: string; displayName: string; username: string; captionOverride?: string | null; linkUrl?: string | null }[];
  extraText?: string[];
};

export type DecideInput = {
  rules: Rules | null;
  post: PostFacts | null;
  /** When each account last had a post handed to Post for Me. Null means the history could not be read. */
  history: Map<string, Date[]> | null;
  /** Every moment the post could go live: now, plus scheduledAt when one is sent. */
  sendTimes: Date[];
};

export function decide({ rules, post, history, sendTimes }: DecideInput): Decision {
  if (!rules) return block("RULES_UNREADABLE", "Posting rules could not be read, so nothing is sent.");
  if (!post) return block("POST_NOT_FOUND", "The post could not be found, so nothing is sent.");
  if (post.accounts.length === 0) return block("NO_ACCOUNTS", "No account on this send could be matched to Sozal, so nothing is sent.");

  const texts = [post.brandName, post.brandSlug, post.caption, post.title, ...(post.extraText ?? [])];
  for (const account of post.accounts) texts.push(account.displayName, account.username, account.captionOverride, account.linkUrl);
  if (texts.some((text) => mentionsBlockedTerm(text, rules.blockedTerms))) {
    return block("BLOCKED_BRAND", "This brand, account or text is on the no-posting list.");
  }

  if (!post.approvedAt) return block("NOT_APPROVED", "This post has not been approved.");

  if (sendTimes.length === 0 || sendTimes.some((at) => Number.isNaN(at.getTime()))) {
    return block("OUTSIDE_HOURS", "The send time could not be read, so nothing is sent.");
  }
  for (const at of sendTimes) {
    const { minute } = localParts(at, rules.utcOffsetMinutes);
    if (minute < rules.startMinute || minute >= rules.endMinute) {
      return block("OUTSIDE_HOURS", `Posts only go out between ${fmt(rules.startMinute)} and ${fmt(rules.endMinute)} ${rules.windowLabel}.`);
    }
  }

  if (!history) return block("HISTORY_UNREADABLE", "The posting history could not be read, so nothing is sent.");
  for (const account of post.accounts) {
    const past = history.get(account.id) ?? [];
    for (const at of sendTimes) {
      const day = localParts(at, rules.utcOffsetMinutes).day;
      const sameDay = past.filter((p) => localParts(p, rules.utcOffsetMinutes).day === day).length;
      if (sameDay >= rules.maxPostsPerAccountPerDay) {
        return block("DAILY_LIMIT", `${account.displayName || account.username} already has ${rules.maxPostsPerAccountPerDay} post today.`);
      }
      if (past.some((p) => Math.abs(at.getTime() - p.getTime()) < rules.minGapMs)) {
        return block("TOO_SOON", `${account.displayName || account.username} posted less than ${rules.minGapMs / 3_600_000} hours from this time.`);
      }
    }
  }
  return { ok: true };
}

function fmt(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}
