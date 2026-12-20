import assert from "node:assert/strict";
import { test } from "node:test";

import { canOpenChannel, channelKey, mergeChannelList, parseChannelInput, parseChannelKey, pickActiveKey, type ChannelListItem } from "./channel-keys";

const UC = "UCrhZPpxflXtXa0Woa1-tITQ";

function item(partial: Partial<ChannelListItem> & { id: string; kind: ChannelListItem["kind"] }): ChannelListItem {
  return {
    key: channelKey(partial.kind, partial.id),
    workspaceId: "ws1",
    brandName: "Build with Samay",
    name: partial.id,
    handle: null,
    avatarUrl: null,
    channelId: null,
    health: "HEALTHY",
    ...partial,
  };
}

test("channel keys round trip and reject junk", () => {
  assert.equal(channelKey("oauth", "cm123abc"), "acct:cm123abc");
  assert.equal(channelKey("public", "cm123abc"), "pub:cm123abc");
  assert.deepEqual(parseChannelKey("acct:cm123abc"), { kind: "oauth", id: "cm123abc" });
  assert.deepEqual(parseChannelKey("pub:cm123abc"), { kind: "public", id: "cm123abc" });
  assert.equal(parseChannelKey("acct:../etc"), null);
  assert.equal(parseChannelKey("other:cm123abc"), null);
  assert.equal(parseChannelKey(""), null);
  assert.equal(parseChannelKey(null), null);
});

test("parseChannelInput accepts handles, ids and channel links", () => {
  assert.deepEqual(parseChannelInput("@buildwithsamay"), { ok: true, handle: "buildwithsamay" });
  assert.deepEqual(parseChannelInput("buildwithsamay"), { ok: true, handle: "buildwithsamay" });
  assert.deepEqual(parseChannelInput(UC), { ok: true, channelId: UC });
  assert.deepEqual(parseChannelInput("https://www.youtube.com/@buildwithsamay/videos"), { ok: true, handle: "buildwithsamay" });
  assert.deepEqual(parseChannelInput("youtube.com/channel/" + UC), { ok: true, channelId: UC });
  assert.deepEqual(parseChannelInput("https://m.youtube.com/c/SomeName"), { ok: true, legacy: { type: "c", name: "SomeName" } });
  assert.deepEqual(parseChannelInput("https://www.youtube.com/user/oldname"), { ok: true, legacy: { type: "user", name: "oldname" } });
});

test("parseChannelInput rejects other hosts, video links and empty input", () => {
  for (const bad of ["", "   ", "https://evil.example.com/@x", "https://youtube.com.evil.com/@abc", "http://169.254.169.254/latest", "https://www.youtube.com/watch?v=abcdefghijk", "https://youtu.be/abcdefghijk", "@a", "a b"]) {
    const result = parseChannelInput(bad);
    assert.equal(result.ok, false, bad);
  }
  const video = parseChannelInput("https://www.youtube.com/watch?v=abcdefghijk");
  assert.equal(video.ok === false && /video/.test(video.error), true);
});

test("adding a channel never replaces an existing one: the merged list keeps every connected channel", () => {
  const bws = item({ id: "acctBWS01", kind: "oauth", name: "Build with Samay", handle: "@buildwithsamay", channelId: UC });
  const other = item({ id: "acctOTHER1", kind: "oauth", name: "Second channel", handle: "@second" });
  const pub = item({ id: "pubONE0001", kind: "public", name: "Someone", handle: "@someone", channelId: "UC" + "a".repeat(22) });
  const merged = mergeChannelList([bws, other], [pub]);
  assert.deepEqual(merged.map((entry) => entry.key), ["acct:acctBWS01", "acct:acctOTHER1", "pub:pubONE0001"]);
});

test("a quick-added channel that is later connected with Google is shown once (by channel id or handle)", () => {
  const connected = item({ id: "acctBWS01", kind: "oauth", handle: "buildwithsamay", channelId: UC });
  const byId = item({ id: "pubBYID001", kind: "public", handle: "@other", channelId: UC });
  const byHandle = item({ id: "pubBYHAND1", kind: "public", handle: "@BuildWithSamay", channelId: "UC" + "b".repeat(22) });
  const elsewhere = item({ id: "pubOTHERWS", kind: "public", workspaceId: "ws2", handle: "@buildwithsamay", channelId: UC });
  const merged = mergeChannelList([connected], [byId, byHandle, elsewhere]);
  assert.deepEqual(merged.map((entry) => entry.key), ["acct:acctBWS01", "pub:pubOTHERWS"]);
});

test("pickActiveKey only selects channels that are in the list", () => {
  const list = [item({ id: "acctBWS01", kind: "oauth" }), item({ id: "pubONE0001", kind: "public" })];
  assert.equal(pickActiveKey(list, "pub:pubONE0001"), "pub:pubONE0001");
  assert.equal(pickActiveKey(list, "pub:nope000001"), null);
  assert.equal(pickActiveKey(list, undefined), null);
});

test("canOpenChannel enforces brand scope", () => {
  const entry = item({ id: "acctBWS01", kind: "oauth" });
  assert.equal(canOpenChannel(entry, ["ws1", "ws3"]), true);
  assert.equal(canOpenChannel(entry, ["ws2"]), false);
  assert.equal(canOpenChannel(null, ["ws1"]), false);
});

test("an account named like the handle shadows the quick-added copy (Post for Me stores the channel name, not the handle)", () => {
  const connected = item({ id: "acctBWS01", kind: "oauth", name: "Build with Samay", handle: null });
  const copy = item({ id: "pubCOPY001", kind: "public", name: "Build with Samay", handle: "@buildwithsamay", channelId: UC });
  const official = item({ id: "pubOFFIC01", kind: "public", name: "Build with Samay Official", handle: "@buildwithsamayofficial", channelId: "UC" + "c".repeat(22) });
  assert.deepEqual(mergeChannelList([connected], [copy, official]).map((entry) => entry.key), ["acct:acctBWS01", "pub:pubOFFIC01"]);
});
