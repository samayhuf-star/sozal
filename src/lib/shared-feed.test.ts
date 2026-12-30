import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, test } from "node:test";

import { FEED_URL as MARKETING_URL } from "@/lib/content-marketing/schedule";
import { FEED_NOT_CONNECTED, fetchSharedFeed } from "@/lib/shared-feed";
import { feedSlotKey, mayPublish } from "@/lib/youtube/approval";
import { buildEpisodeFeed, FEED_URL as YOUTUBE_URL } from "@/lib/youtube/episode-feed";
import { feedItem } from "@/lib/youtube/video-items";

const KEY = "test-feed-key";
const realFetch = globalThis.fetch;
const realKey = process.env.SCHEDULE_FEED_KEY;
let calls: Array<{ url: string; init: RequestInit }> = [];

function stubFetch(reply: (url: string, init: RequestInit) => Response | Promise<Response>) {
  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: String(input), init });
    return reply(String(input), init);
  }) as typeof fetch;
}

beforeEach(() => {
  calls = [];
  process.env.SCHEDULE_FEED_KEY = KEY;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  if (realKey === undefined) delete process.env.SCHEDULE_FEED_KEY;
  else process.env.SCHEDULE_FEED_KEY = realKey;
});

test("both feeds use the private addresses and send the key as X-Feed-Key", async () => {
  assert.equal(MARKETING_URL, "https://esamay.live/private-feeds/marketing.json");
  assert.equal(YOUTUBE_URL, "https://esamay.live/private-feeds/youtube.json");
  stubFetch(() => Response.json({ schema_version: "1.0" }));
  for (const url of [MARKETING_URL, YOUTUBE_URL]) {
    const result = await fetchSharedFeed(url);
    assert.equal(result.ok, true);
    assert.ok(!JSON.stringify(result).includes(KEY));
  }
  assert.deepEqual(calls.map((call) => call.url), [MARKETING_URL, YOUTUBE_URL]);
  for (const { init } of calls) {
    assert.equal(new Headers(init.headers).get("X-Feed-Key"), KEY);
    assert.equal(init.redirect, "manual");
  }
});

test("without the key no request is made, even when an earlier copy is cached", async () => {
  const url = "https://esamay.live/private-feeds/test-missing.json";
  stubFetch(() => Response.json({ schema_version: "1.0" }));
  assert.equal((await fetchSharedFeed(url)).ok, true);
  calls = [];
  for (const value of [undefined, "", "   "]) {
    if (value === undefined) delete process.env.SCHEDULE_FEED_KEY;
    else process.env.SCHEDULE_FEED_KEY = value;
    const result = await fetchSharedFeed(url, { refresh: true });
    assert.equal(result.ok === false && result.error, FEED_NOT_CONNECTED);
  }
  assert.equal(calls.length, 0);
});

test("a 404 is an error that does not contain the key", async () => {
  stubFetch(() => new Response("not found", { status: 404 }));
  const result = await fetchSharedFeed("https://esamay.live/private-feeds/test-404.json");
  assert.equal(result.ok === false && result.error, "The feed answered HTTP 404.");
  assert.ok(!JSON.stringify(result).includes(KEY));
});

test("a redirect is not followed, so the key never reaches the other address", async () => {
  // Real HTTP and Node's real fetch: only the address is swapped for a local server.
  const seen: Array<{ path: string | undefined; key: unknown }> = [];
  const server = createServer((request, response) => {
    seen.push({ path: request.url, key: request.headers["x-feed-key"] });
    if (request.url === "/elsewhere") response.end(JSON.stringify({ schema_version: "1.0" }));
    else response.writeHead(302, { Location: "/elsewhere" }).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  try {
    stubFetch((url, init) => realFetch(origin + new URL(url).pathname, init));
    const result = await fetchSharedFeed("https://esamay.live/private-feeds/test-redirect.json");
    assert.equal(result.ok === false && result.error, "The feed answered HTTP 302.");
    assert.deepEqual(seen, [{ path: "/private-feeds/test-redirect.json", key: KEY }]);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test("the key is only ever sent to https://esamay.live", async () => {
  stubFetch(() => Response.json({ schema_version: "1.0" }));
  for (const url of ["http://esamay.live/a.json", "https://home.esamay.live/a.json", "https://esamay.live.example.com/a.json", "https://esamay.live:8443/a.json", "https://esamay.live@example.com/a.json"]) {
    assert.equal((await fetchSharedFeed(url)).ok, false, url);
  }
  assert.equal(calls.length, 0);
});

test("a malformed key is not quoted back in the error", async () => {
  process.env.SCHEDULE_FEED_KEY = "secret-part\nsecond-line";
  // The real fetch rejects this header before opening a connection.
  const result = await fetchSharedFeed("https://esamay.live/private-feeds/test-malformed.json");
  assert.equal(result.ok === false && result.error, "Could not reach the feed.");
  assert.ok(!JSON.stringify(result).includes("secret-part"));
});

test("approved_by_samay in the feed approves nothing: the slot is Pending and is not a post", () => {
  const [slot] = buildEpisodeFeed({ slots: [{ day_index: 1, episode_name: "Intro", course_name: "Course", episode_number: 1, publish_datetime_utc: "2026-12-20T12:00:00Z", status: "Awaiting Approval", approved_by_samay: true, video_url: null }] }).slots;
  const item = feedItem(slot);
  assert.equal(item.sourceStatus, "Awaiting Approval");
  assert.equal(item.decision, "PENDING");
  assert.equal(mayPublish(item.decision), false);
  assert.equal(item.kind, "feed");
  assert.equal(feedSlotKey(slot), "feed:course:1");
});
