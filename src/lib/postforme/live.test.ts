import assert from "node:assert/strict";
import { test } from "node:test";

import Module from "node:module";
import { before } from "node:test";

// live.ts imports "server-only", which throws outside a React Server Component. Stub it for the test.
const loader = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown };
const originalLoad = loader._load;
loader._load = function (request: string, ...rest: unknown[]) {
  if (request === "server-only") return {};
  return originalLoad.call(this, request, ...rest);
};
let feedPost: typeof import("./live").feedPost;
before(async () => {
  feedPost = (await import("./live")).feedPost;
});

test("nested X public_metrics are parsed correctly", () => {
  const row = {
    id: "x-123",
    platform_url: "https://x.com/user/status/123",
    caption: "Test post",
    posted_at: "2024-01-01T00:00:00Z",
    metrics: {
      public_metrics: {
        impression_count: 12,
        like_count: 1,
        reply_count: 0,
        retweet_count: 2,
        quote_count: 1,
        bookmark_count: 0,
      },
      organic_metrics: {
        impression_count: 10,
        like_count: 1,
        reply_count: 0,
        retweet_count: 2,
        quote_count: 1,
      },
    },
  };
  const result = feedPost(row, 0);
  assert.ok(result);
  assert.equal(result.id, "x-123");
  assert.equal(result.url, "https://x.com/user/status/123");
  assert.equal(result.caption, "Test post");
  assert.equal(result.postedAt, "2024-01-01T00:00:00Z");
  assert.equal(result.metrics.views, 12);
  assert.equal(result.metrics.likes, 1);
  assert.equal(result.metrics.comments, 0);
  assert.equal(result.metrics.shares, 3); // retweet_count + quote_count
});

test("flat metrics payload (e.g., Threads) still parses as before", () => {
  const row = {
    id: "threads-456",
    platform_url: "https://threads.net/post/456",
    caption: "Threads post",
    posted_at: "2024-01-01T00:00:00Z",
    metrics: {
      views: 100,
      likes: 50,
      replies: 10,
      reposts: 5,
      quotes: 3,
      shares: 8,
    },
  };
  const result = feedPost(row, 0);
  assert.ok(result);
  assert.equal(result.metrics.views, 100);
  assert.equal(result.metrics.likes, 50);
  assert.equal(result.metrics.comments, 10);
  assert.equal(result.metrics.shares, 8);
});

test("metrics: null stays all null", () => {
  const row = {
    id: "fb-789",
    platform_url: "https://facebook.com/post/789",
    caption: "Facebook post",
    posted_at: "2024-01-01T00:00:00Z",
    metrics: null,
  };
  const result = feedPost(row, 0);
  assert.ok(result);
  assert.equal(result.metrics.views, null);
  assert.equal(result.metrics.likes, null);
  assert.equal(result.metrics.comments, null);
  assert.equal(result.metrics.shares, null);
});

test("missing metrics stays all null", () => {
  const row = {
    id: "bsky-999",
    platform_url: "https://bsky.app/post/999",
    caption: "Bluesky post",
    posted_at: "2024-01-01T00:00:00Z",
  };
  const result = feedPost(row, 0);
  assert.ok(result);
  assert.equal(result.metrics.views, null);
  assert.equal(result.metrics.likes, null);
  assert.equal(result.metrics.comments, null);
  assert.equal(result.metrics.shares, null);
});

test("numeric strings in public_metrics are converted to numbers", () => {
  const row = {
    id: "x-numstring",
    metrics: {
      public_metrics: {
        impression_count: "123",
        like_count: "45",
        reply_count: "6",
        retweet_count: "7",
        quote_count: "8",
      },
    },
  };
  const result = feedPost(row, 0);
  assert.ok(result);
  assert.equal(result.metrics.views, 123);
  assert.equal(result.metrics.likes, 45);
  assert.equal(result.metrics.comments, 6);
  assert.equal(result.metrics.shares, 15); // 7 + 8
});

test("flat parsing takes priority over nested, with fallback", () => {
  const row = {
    id: "mixed",
    metrics: {
      views: 100, // flat value
      public_metrics: {
        impression_count: 12, // nested value, lower priority
        like_count: 1,
        reply_count: 0,
        retweet_count: 2,
        quote_count: 1,
      },
    },
  };
  const result = feedPost(row, 0);
  assert.ok(result);
  assert.equal(result.metrics.views, 100); // flat takes priority
  assert.equal(result.metrics.likes, 1); // only nested available
  assert.equal(result.metrics.comments, 0); // only nested available
  assert.equal(result.metrics.shares, 3); // only nested available
});

test("retweet/quote null stays shares null", () => {
  const row = {
    id: "x-zero-shares",
    metrics: {
      public_metrics: {
        impression_count: 100,
        like_count: 5,
        reply_count: 2,
        retweet_count: null,
        quote_count: null,
      },
    },
  };
  const result = feedPost(row, 0);
  assert.ok(result);
  assert.equal(result.metrics.views, 100);
  assert.equal(result.metrics.likes, 5);
  assert.equal(result.metrics.comments, 2);
  assert.equal(result.metrics.shares, null); // both retweet and quote are null
});

import { nextCursor } from "./cursor";

test("nextCursor prefers meta.next_cursor", () => {
  assert.equal(nextCursor({ meta: { next_cursor: "abc", cursor: "zzz", has_more: true } }), "abc");
  assert.equal(nextCursor({ next_cursor: "top" }), "top");
});

test("nextCursor follows meta.cursor while meta.has_more is true", () => {
  assert.equal(nextCursor({ data: [], meta: { cursor: "c2", has_more: true } }), "c2");
  assert.equal(nextCursor({ data: [], meta: { cursor: 42, has_more: true } }), "42");
});

test("nextCursor stops when has_more is false or cursor is missing", () => {
  assert.equal(nextCursor({ meta: { cursor: "c9", has_more: false } }), null);
  assert.equal(nextCursor({ meta: { has_more: true } }), null);
  assert.equal(nextCursor({ meta: {} }), null);
  assert.equal(nextCursor(null), null);
});
