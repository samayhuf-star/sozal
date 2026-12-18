import "server-only";

import { redactUpstream, postForMeGet, PostForMeError } from "@/lib/postforme/live";
import {
  bdtBoundaries,
  countPostsByWindow,
  dataRows,
  metaTotal,
  readRateLimit,
  summarizeAccounts,
  type AccountSummary,
  type PostCounts,
  type RateLimit,
} from "@/lib/postforme/usage-core";

const PAGE = 100;
const MAX_POST_PAGES = 5;
const MIN_GAP_MS = 500; // <= 2 requests per second

export type LiveSnapshot = {
  reachable: boolean;
  /** Redacted, truncated message when reachable is false (or a note when showing a cached snapshot). */
  error: string | null;
  fetchedAt: string;
  /** True when the numbers come from the last good snapshot rather than this request. */
  stale: boolean;
  accounts: AccountSummary | null;
  posts: (PostCounts & { total: number; partial: boolean }) | null;
  rateLimit: RateLimit | null;
};

let lastGood: LiveSnapshot | null = null;
let lastCallAt = 0;

async function paced() {
  const wait = lastCallAt + MIN_GAP_MS - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastCallAt = Date.now();
}

async function get(path: string) {
  await paced();
  return postForMeGet(path, 8000);
}

function errorText(error: unknown) {
  if (error instanceof PostForMeError) {
    if (error.status === 429) return "Post for Me rate limit reached (429). Try again in a few seconds.";
    return redactUpstream(error.message).slice(0, 200);
  }
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") return "Post for Me did not answer within 8 seconds.";
    return redactUpstream(error.message).slice(0, 200);
  }
  return "Post for Me request failed.";
}

function createdAtOf(row: unknown) {
  const raw = row && typeof row === "object" ? (row as Record<string, unknown>).created_at : null;
  const time = typeof raw === "string" ? new Date(raw).getTime() : NaN;
  return Number.isFinite(time) ? time : null;
}

async function loadAllPosts(now: Date) {
  const first = await get(`/v1/social-posts?limit=${PAGE}`);
  const total = metaTotal(first.body);
  const rows = [...dataRows(first.body)];
  let rate = readRateLimit(first.headers);
  const known = total ?? rows.length;
  let partial = known > rows.length;
  if (partial) {
    // Work out whether the list is newest-first so a truncated read still covers recent windows.
    const a = createdAtOf(rows[0]);
    const b = createdAtOf(rows[rows.length - 1]);
    const ascending = a !== null && b !== null && a < b;
    const pages = Math.min(MAX_POST_PAGES, Math.ceil(known / PAGE));
    for (let page = 1; page < pages; page += 1) {
      const offset = ascending ? Math.max(0, known - PAGE * (page + 1)) : page * PAGE;
      const next = await get(`/v1/social-posts?limit=${PAGE}&offset=${offset}`);
      rate = readRateLimit(next.headers) ?? rate;
      const batch = dataRows(next.body);
      rows.push(...batch);
      if (batch.length < PAGE) break;
    }
    partial = known > rows.length;
  }
  const counts = countPostsByWindow(rows, bdtBoundaries(now), now);
  return { total: known, counts, partial, rate };
}

export async function fetchLiveSnapshot(): Promise<LiveSnapshot> {
  const now = new Date();
  try {
    const accountRes = await get(`/v1/social-accounts?limit=${PAGE}`);
    const accounts = summarizeAccounts(dataRows(accountRes.body), metaTotal(accountRes.body));
    let rateLimit = readRateLimit(accountRes.headers);
    const posts = await loadAllPosts(now);
    rateLimit = posts.rate ?? rateLimit;
    const snapshot: LiveSnapshot = {
      reachable: true,
      error: posts.partial
        ? `Post counts cover the newest ${MAX_POST_PAGES * PAGE} of ${posts.total} posts; all-time total is from Post for Me's own count.`
        : null,
      fetchedAt: now.toISOString(),
      stale: false,
      accounts,
      posts: { ...posts.counts, total: posts.total, partial: posts.partial },
      rateLimit,
    };
    lastGood = snapshot;
    return snapshot;
  } catch (error) {
    const message = errorText(error);
    if (lastGood) {
      return { ...lastGood, reachable: false, stale: true, error: `${message} Showing the last good snapshot.` };
    }
    return {
      reachable: false,
      error: message,
      fetchedAt: now.toISOString(),
      stale: false,
      accounts: null,
      posts: null,
      rateLimit: null,
    };
  }
}
