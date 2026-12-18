import assert from "node:assert/strict";
import test from "node:test";

import { countHashtags, extractHashtags } from "@/lib/hashtags";
import { captionFor } from "@/lib/autopilot/captions";
import { applySuggestion, fitOverrides, needsHashtags, shouldAutoFill } from "./composer";
import { clipCopyInput, clipDraftFields } from "./clip";
import { buildCopyPrompt, ensureHashtags, generateSocialCopy, type CopyInput } from "./generate";
import { fitCaptionForPlatform, platformCopy, publishOverrides } from "./platform";
import { truncateWeighted, weightedLength } from "./weight";

const brand = { name: "Klenzer Storage Cleaner", brandType: "MOBILE_APP", tagline: "Free up phone storage fast", valueProps: "Finds duplicate photos in seconds", brandHashtags: ["KlenzerApps"] };
const input: CopyInput = { brand, topic: "duplicate photo cleanup", title: "Clean your gallery", mediaFilenames: ["gallery-cleanup-demo.mp4"] };
const distinct = (tags: string[]) => new Set(tags.map((tag) => tag.toLowerCase())).size === tags.length;

test("ensureHashtags always returns 7-8 distinct tags, whatever the AI gave", () => {
  for (const given of [[], ["a"], ["Photos", "photos", "#Photos", "fyp", "viral"], Array.from({ length: 20 }, (_, i) => `Tag${i}x`), "storage, cleanup", undefined]) {
    const tags = ensureHashtags(given, input);
    assert.ok(tags.length >= 7 && tags.length <= 8, `${JSON.stringify(given)} -> ${tags.length}`);
    assert.ok(distinct(tags), tags.join(","));
    assert.ok(!tags.some((tag) => ["fyp", "viral"].includes(tag.toLowerCase())));
  }
});

test("ensureHashtags puts a brand tag in, keeps AI order, and works for an unusable brand name", () => {
  const tags = ensureHashtags(["PhotoCleanup", "StorageTips", "iPhoneHacks", "GalleryClean", "DuplicatePhotos", "FreeSpace", "PhoneStorage", "CleanPhone"], input);
  assert.equal(tags[0], "KlenzerApps");
  assert.equal(tags[1], "PhotoCleanup");
  assert.equal(tags.length, 8);
  const odd = ensureHashtags([], { brand: { name: "!!!" } });
  assert.ok(odd.length >= 7 && distinct(odd));
});

test("generateSocialCopy cleans AI output and tops up when it returns fewer than 7", async () => {
  const copy = await generateSocialCopy(input, {
    write: async () => ({ description: "Is your gallery full of copies? Klenzer finds duplicate photos in seconds #ad. Try it today.", hashtags: ["#PhotoCleanup", "photocleanup", "StorageTips", "viral"] }),
  });
  assert.equal(copy.source, "ai");
  assert.ok(copy.hashtags.length >= 7 && copy.hashtags.length <= 8 && distinct(copy.hashtags));
  assert.ok(!copy.description.includes("#"), "no hashtags inside the description");
  assert.ok(copy.hashtags.includes("PhotoCleanup"));
});

test("generateSocialCopy falls back (never throws) on failure, junk, and timeout", async () => {
  const failures = [
    () => Promise.reject(new Error("Ollama down")),
    () => Promise.resolve("not json"),
    () => Promise.resolve({}),
    () => new Promise<never>(() => {}),
  ];
  for (const write of failures) {
    const copy = await generateSocialCopy(input, { write, timeoutMs: 50 });
    assert.equal(copy.source, "fallback");
    assert.ok(copy.description.length > 30);
    assert.ok(copy.hashtags.length >= 7 && copy.hashtags.length <= 8 && distinct(copy.hashtags));
    assert.ok(copy.description.includes("Klenzer"));
  }
  const bare = await generateSocialCopy({ brand: { name: "X" } }, { write: () => Promise.reject(new Error("x")) });
  assert.ok(bare.hashtags.length >= 7);
});

test("prompt carries the brand facts and the post context", () => {
  const prompt = buildCopyPrompt({ ...input, clip: { title: "Clip one", description: "Clip text here" }, caption: "my words #old" });
  for (const bit of ["Klenzer Storage Cleaner", "Free up phone storage fast", "Finds duplicate photos", "#KlenzerApps", "duplicate photo cleanup", "Clip one", "Clip text here", "gallery-cleanup-demo.mp4", "my words", "exactly 8"]) {
    assert.ok(prompt.includes(bit), bit);
  }
});

test("rich networks carry all 7-8 tags; Quora none; Threads within 500", () => {
  const tags = ensureHashtags([], input);
  const description = "Is your gallery full of copies? Klenzer finds duplicate photos in seconds. Try it today. ".repeat(40);
  for (const platform of ["INSTAGRAM", "TIKTOK", "TIKTOK_BUSINESS", "YOUTUBE", "LINKEDIN", "FACEBOOK", "PINTEREST", "THREADS"]) {
    const text = platformCopy(platform, { description, hashtags: tags });
    assert.equal(countHashtags(text), tags.length, platform);
    const limit = { PINTEREST: 500, THREADS: 500, INSTAGRAM: 2200, TIKTOK: 2200, TIKTOK_BUSINESS: 2200, LINKEDIN: 3000 }[platform] ?? 5000;
    assert.ok(text.length <= limit, `${platform} ${text.length}`);
    assert.ok(text.startsWith("Is your gallery full of copies?"), "hook kept");
  }
  assert.equal(countHashtags(platformCopy("QUORA", { description: "Hello #there world", hashtags: tags })), 0);
});

test("X: weighted length <= 280 with URLs and emoji, 2 tags, hook kept", () => {
  const tags = ensureHashtags([], input);
  const description = `🚀 Free up your phone today! ${"Klenzer finds duplicate photos in seconds and clears cache. ".repeat(10)}https://klenzer.example/download/very/long/path?x=1`;
  const x = platformCopy("X", { description, hashtags: tags });
  assert.ok(weightedLength(x) <= 280, `${weightedLength(x)}`);
  assert.ok(x.startsWith("🚀 Free up your phone today!"));
  assert.equal(countHashtags(x), 2);
  const cjk = platformCopy("X", { description: "日本語のテキスト".repeat(60), hashtags: tags });
  assert.ok(weightedLength(cjk) <= 280, `${weightedLength(cjk)}`);
  assert.equal(weightedLength("a https://example.com/very/long/link/here b"), 1 + 1 + 23 + 1 + 1);
  assert.equal(weightedLength("🚀a"), 3);
});

test("Bluesky: weighted <= 300; trims tail not hook; short captions keep their tags", () => {
  const tags = ensureHashtags([], input);
  const long = `Hook sentence first. ${"More body text goes here. ".repeat(40)} https://example.com/x`;
  const bsky = platformCopy("BLUESKY", { description: long, hashtags: tags });
  assert.ok(weightedLength(bsky) <= 300);
  assert.ok(bsky.startsWith("Hook sentence first."));
  const short = platformCopy("BLUESKY", { description: "Short post.", hashtags: tags });
  assert.equal(short, `Short post.\n\n#${tags[0]} #${tags[1]}`);
});

test("fitCaptionForPlatform: fitting never throws, keeps fitting captions, tags survive when they fit", () => {
  const tags = ensureHashtags([], input);
  const caption = `${"Word ".repeat(120)}\n\n${tags.map((tag) => `#${tag}`).join(" ")}`;
  const fitted = fitCaptionForPlatform("X", caption);
  assert.ok(weightedLength(fitted) <= 280);
  assert.equal(countHashtags(fitted), 2);
  assert.equal(fitCaptionForPlatform("X", "tiny #a"), "tiny #a");
  assert.equal(fitCaptionForPlatform("QUORA", "Answer text #a #b"), "Answer text");
  assert.ok(weightedLength(fitCaptionForPlatform("X", "x".repeat(2000))) <= 280);
  assert.doesNotThrow(() => fitCaptionForPlatform("NOPE", ""));
  assert.equal(truncateWeighted("a b c", 0), "");
});

test("publish safety net fits only over-limit X/Bluesky captions and keeps other overrides", () => {
  const long = "Hook. " + "body ".repeat(100);
  const out = publishOverrides(long, [
    { platform: "X", accountId: "x1" },
    { platform: "BLUESKY", accountId: "b1", override: "short bluesky text" },
    { platform: "INSTAGRAM", accountId: "i1" },
    { platform: "LINKEDIN", accountId: "l1", override: "custom li" },
    { platform: "X", accountId: "x2", override: "z".repeat(900) },
  ]);
  const byId = Object.fromEntries(out.map((item) => [item.accountId, item.caption]));
  assert.ok(weightedLength(byId.x1) <= 280 && byId.x1.startsWith("Hook."));
  assert.equal(byId.b1, "short bluesky text");
  assert.equal(byId.i1, undefined);
  assert.equal(byId.l1, "custom li");
  assert.ok(weightedLength(byId.x2) <= 280);
});

test("autopilot captionFor routes through the same rules", () => {
  const tags = ensureHashtags([], input);
  assert.equal(countHashtags(captionFor("INSTAGRAM", "Caption body text goes here for the post today.", tags)), tags.length);
  assert.equal(countHashtags(captionFor("QUORA", "Body", tags)), 0);
  assert.ok(weightedLength(captionFor("X", "x ".repeat(400), tags)) <= 280);
});

test("composer: empty caption is filled, typed text is never overwritten or removed", () => {
  const suggestion = { description: "Relevant description here for the post.", hashtags: ensureHashtags([], input) };
  const filled = applySuggestion("", suggestion);
  assert.ok(filled.text.startsWith("Relevant description"));
  assert.equal(countHashtags(filled.text), suggestion.hashtags.length);

  const typed = "My own words #mine";
  const result = applySuggestion(typed, suggestion);
  assert.ok(result.text.startsWith(typed));
  assert.ok(countHashtags(result.text) >= 7 && countHashtags(result.text) <= 8);
  assert.ok(!result.text.includes("Relevant description"));
  assert.ok(extractHashtags(result.text).includes("mine"));

  const full = applySuggestion(filled.text, suggestion);
  assert.equal(full.changed, false);
  assert.equal(full.text, filled.text);
  assert.equal(needsHashtags(typed), true);
  assert.equal(needsHashtags(filled.text), false);
  assert.equal(shouldAutoFill({ caption: "  ", uploadedVideo: true }), true);
  assert.equal(shouldAutoFill({ caption: "hi", uploadedVideo: true }), false);
  assert.equal(shouldAutoFill({ caption: "", uploadedVideo: false }), false);
});

test("composer: X/Bluesky overrides are fitted unless the user wrote their own; Quora loses tags", () => {
  const long = "Hook. " + "body ".repeat(100) + "#a #b #c";
  const accounts = [{ id: "x", platform: "X" }, { id: "b", platform: "BLUESKY" }, { id: "q", platform: "QUORA" }, { id: "i", platform: "INSTAGRAM" }];
  const first = fitOverrides({ caption: long, accounts, overrides: { b: "my own bluesky text" }, auto: {} });
  assert.ok(weightedLength(first.overrides.x) <= 280);
  assert.equal(first.overrides.b, "my own bluesky text");
  assert.equal(countHashtags(first.overrides.q), 0);
  assert.equal(first.overrides.i, undefined);
  // Caption shortened later: our own earlier override is cleared, the user's stays.
  const second = fitOverrides({ caption: "Short caption", accounts, overrides: first.overrides, auto: first.auto });
  assert.equal(second.overrides.x, "");
  assert.equal(second.overrides.b, "my own bluesky text");
  // The user edits the auto-written override: now it is theirs.
  const third = fitOverrides({ caption: long, accounts, overrides: { ...first.overrides, x: "edited by me" }, auto: first.auto });
  assert.equal(third.overrides.x, "edited by me");
});

test("clips: caption = relevant description + 7-8 hashtags, with fallback on AI failure", async () => {
  const clip = { title: "3 gallery cleanup tricks", description: "Delete duplicates, clear cache and offload old videos to free space on your phone." };
  const ai = await generateSocialCopy(clipCopyInput(brand, clip, "clip-1.mp4"), { write: async () => ({ description: "Three quick cleanup tricks that free gigabytes. Klenzer shows how. Watch now.", hashtags: ["GalleryCleanup", "FreeSpace", "PhoneTips", "StorageHacks", "iPhoneTips", "CleanPhone"] }) });
  const fields = clipDraftFields(clip, ai);
  assert.equal(fields.title, clip.title);
  assert.ok(fields.caption.startsWith("Three quick cleanup tricks"));
  assert.ok(countHashtags(fields.caption) >= 7 && countHashtags(fields.caption) <= 8);

  const down = await generateSocialCopy(clipCopyInput(brand, clip), { write: () => Promise.reject(new Error("down")) });
  const fb = clipDraftFields(clip, down);
  assert.ok(fb.caption.startsWith("Delete duplicates, clear cache"), "engine description kept");
  assert.ok(countHashtags(fb.caption) >= 7 && countHashtags(fb.caption) <= 8);
  assert.equal(clipDraftFields(null, down).title, null);
});
