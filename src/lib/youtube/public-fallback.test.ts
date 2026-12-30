import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { FakeDb, stubModules } from "@/lib/testing/harness";

const ID = "UCabcdefghijklmnopqrstuv";
const OTHER = "UCzyxwvutsrqponmlkjihgfe";
const db = new FakeDb();
let feed: () => Promise<{ rows: Record<string, unknown>[]; complete: boolean }>;
let userId: string | null;
let pages: Record<string, string>;
let asked: string[];

stubModules({
  "@/lib/db": { prisma: db.client() },
  "@/lib/env": { env: (name: string) => (name === "POSTFORME_API_KEY" ? "test" : undefined) },
  "@/lib/settings": { loadSettings: async () => undefined },
  "@/lib/youtube/media-probe": { probeMedia: async () => ({ durationSec: null, resolution: null }) },
  "@/lib/postforme/live": { readFeedRows: () => feed(), liveAdapter: { getAccount: async () => ({ id: "spc", platformUserId: userId, externalId: "ws" }) } },
});
globalThis.fetch = (async (input: string | URL | Request) => {
  const url = decodeURIComponent(String(input));
  asked.push(url);
  return url in pages ? new Response(pages[url]) : new Response("", { status: 404 });
}) as typeof fetch;

const initial = (contents: unknown[]) => `<html><script>var ytInitialData = ${JSON.stringify({ contents })};</script></html>`;
const listing = (id: string) => ({
  [`https://www.youtube.com/channel/${id}/videos`]: initial([{ videoRenderer: { videoId: "longvideo01", title: { simpleText: "Long one" }, viewCountText: { simpleText: "2,345 views" } } }]),
  [`https://www.youtube.com/channel/${id}/shorts`]: initial([
    { shortsLockupViewModel: { accessibilityText: "Short one, 5 views - play Short", onTap: { innertubeCommand: { reelWatchEndpoint: { videoId: "shortvideo1" } } } } },
  ]),
});

let run = 0;
let account = "";
async function load(options: { refresh?: boolean } = {}) {
  const { getChannelData } = await import("@/lib/youtube/channel");
  const data = await getChannelData("ws", { accountId: account, ...options });
  assert.ok(data.connected);
  return data;
}

beforeEach(() => {
  run += 1;
  account = `acc${run}`; // the loader remembers each account for 15 minutes
  for (const model of ["socialAccount", "youtubePublicChannel", "postTarget", "post"]) db.rows(model).length = 0;
  db.rows("socialAccount").push({ id: account, workspaceId: "ws", platform: "YOUTUBE", postformeAccountId: "spc", displayName: "Build with Samay", username: "Build with Samay", avatarUrl: null, health: "HEALTHY", disconnectedAt: null, connectedAt: new Date() });
  feed = async () => ({ rows: [], complete: true });
  userId = null;
  pages = {};
  asked = [];
});

test("a connected channel with an empty feed shows its public videos", async () => {
  userId = ID;
  pages = listing(ID);
  const data = await load();
  assert.deepEqual(data.videos.map((video) => [video.id, video.views, video.isShort]), [["longvideo01", 2345, false], ["shortvideo1", 5, true]]);
  assert.equal(data.kpis.totalVideos, 2);
  assert.equal(data.videosFrom, "public");
  assert.equal(data.feedComplete, false);
  assert.equal(data.videos[0].studioUrl, "https://studio.youtube.com/video/longvideo01/edit");
});

test("a feed that cannot be read falls back too, and only fails when nothing is found", async () => {
  userId = ID;
  feed = async () => { throw new Error("feed down"); };
  await assert.rejects(load(), /feed down/);
  pages = listing(ID);
  assert.equal((await load()).videos.length, 2);
});

test("a failed refresh does not swap a full list for the short public one", async () => {
  userId = ID;
  pages = listing(ID);
  feed = async () => ({ rows: [{ platform_post_id: "privatevid1", caption: "Private" }], complete: true });
  assert.equal((await load()).videosFrom, "feed");
  feed = async () => { throw new Error("feed down"); };
  await assert.rejects(load({ refresh: true }), /feed down/);
  assert.deepEqual((await load()).videos.map((video) => video.id), ["privatevid1"]);
});

test("a feed with videos is used as before", async () => {
  userId = ID;
  pages = listing(ID);
  feed = async () => ({ rows: [{ platform_post_id: "privatevid1", caption: "Private", metrics: { views: 9 } }], complete: true });
  const data = await load();
  assert.deepEqual(data.videos.map((video) => video.id), ["privatevid1"]);
  assert.equal(data.videosFrom, "feed");
  assert.equal(data.feedComplete, true);
});

test("without an id from Post for Me, a video Sozal published there tells which channel it is", async () => {
  db.rows("post").push({ id: "p1", publishedAt: new Date() });
  db.rows("postTarget").push({ id: "t1", postId: "p1", socialAccountId: account, status: "PUBLISHED", platformUrl: "https://www.youtube.com/shorts/shortvideo1" });
  pages = {
    ...listing(ID),
    "https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=shortvideo1&format=json": JSON.stringify({ author_url: "https://www.youtube.com/@samaybuilds" }),
    "https://www.youtube.com/@samaybuilds": `<script>{"externalId":"${ID}"}</script>`,
  };
  const data = await load();
  assert.equal(data.channelId, ID);
  assert.equal(data.videos.length, 2);
});

test("a channel of the same brand that was added by link gives the id, but not one of another brand", async () => {
  db.rows("youtubePublicChannel").push({ id: "y1", workspaceId: "other", channelId: OTHER, handle: "buildwithsamay", title: "Build with Samay" });
  pages = { ...listing(ID), ...listing(OTHER) };
  assert.equal((await load()).videos.length, 0);
  db.rows("youtubePublicChannel").push({ id: "y2", workspaceId: "ws", channelId: ID, handle: "buildwithsamay", title: "Build with Samay" });
  const data = await load({ refresh: true });
  assert.equal(data.channelId, ID);
  assert.equal(data.videos.length, 2);
});

test("a display name alone never picks a channel", async () => {
  db.rows("socialAccount")[0].username = "krosz";
  pages = {
    "https://www.youtube.com/@krosz/videos": listing(OTHER)[`https://www.youtube.com/channel/${OTHER}/videos`],
    "https://www.youtube.com/@krosz/shorts": listing(OTHER)[`https://www.youtube.com/channel/${OTHER}/shorts`],
  };
  const data = await load();
  assert.equal(data.channelId, null);
  assert.equal(data.videos.length, 0);
});
