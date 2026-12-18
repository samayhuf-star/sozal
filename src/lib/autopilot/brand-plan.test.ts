import assert from "node:assert/strict";
import test from "node:test";

import { countHashtags } from "@/lib/hashtags";
import { HASHTAG_LIMITS } from "@/lib/hashtags";
import { weightedLength } from "@/lib/social-copy/weight";

import {
  brandTagFromName,
  buildHashtags,
  buildHighValuePrompt,
  checkCaptionQuality,
  inferBrandType,
  platformVariant,
  selectLinks,
  templateCaption,
  type BrandProfile,
} from "./brand-plan";

const app: BrandProfile = {
  name: "Klenzer Storage Cleaner",
  appStoreUrl: "https://apps.apple.com/app/id1",
  playStoreUrl: "https://play.google.com/store/apps/details?id=x",
  primaryUrl: "https://klenzer.example",
  brandHashtags: ["KlenzerApps"],
  tagline: "Free up phone storage fast",
  valueProps: "Finds duplicate photos in seconds\nClears app cache with one tap",
};

test("brand type: explicit wins, otherwise inferred from links, accounts and words", () => {
  assert.equal(inferBrandType({ ...app, brandType: "GYM" }), "GYM");
  assert.equal(inferBrandType(app), "MOBILE_APP");
  assert.equal(inferBrandType({ name: "Build with Samay", connectedPlatforms: ["YOUTUBE"] }), "YOUTUBE_CHANNEL");
  assert.equal(inferBrandType({ name: "Samay Academy", courseUrl: "https://c.example" }), "COURSE");
  assert.equal(inferBrandType({ name: "Iron House Gym" }), "GYM");
  assert.equal(inferBrandType({ name: "Goa Backpacker Hostel", bookingUrl: "https://b.example" }), "HOSTEL");
  assert.equal(inferBrandType({ name: "Sea View Villa" }), "VILLA");
  assert.equal(inferBrandType({ name: "Krosz Visa", primaryUrl: "https://krosz.example" }), "SERVICE");
  assert.equal(inferBrandType({ name: "Mystery" }), "OTHER");
  assert.equal(inferBrandType({ name: "Show", mainVideoUrl: "https://youtu.be/x" }), "VIDEO_SERIES");
  assert.equal(inferBrandType({ name: "Bad", brandType: "NOPE", appStoreUrl: "https://a.example" }), "MOBILE_APP");
});

test("link selection per brand type", () => {
  assert.deepEqual(selectLinks(app).urls.map((item) => item.label), ["iPhone", "Android"]);
  assert.equal(selectLinks({ name: "A", mainVideoUrl: "https://youtu.be/v", youtubeChannelUrl: "https://youtube.com/@a" }, "YOUTUBE_CHANNEL").urls[0].url, "https://youtu.be/v");
  assert.equal(selectLinks({ name: "A", youtubeChannelUrl: "https://youtube.com/@a" }, "YOUTUBE_CHANNEL").urls[0].url, "https://youtube.com/@a");
  assert.equal(selectLinks({ name: "A", courseUrl: "https://c.example", mainVideoUrl: "https://youtu.be/v" }, "COURSE").urls[0].url, "https://c.example");
  assert.equal(selectLinks({ name: "A", bookingUrl: "https://book.example", primaryUrl: "https://site.example" }, "VILLA").urls[0].url, "https://book.example");
  assert.equal(selectLinks({ name: "A", primaryUrl: "https://site.example" }, "SAAS").urls[0].url, "https://site.example");
  assert.equal(selectLinks({ name: "A", playStoreUrl: "https://play.example/x" }, "MOBILE_APP").urls.length, 1);
  assert.equal(selectLinks({ name: "A", primaryUrl: "javascript:alert(1)" }, "SAAS").urls.length, 0, "only http(s) links");
  assert.equal(selectLinks({ name: "A" }, "SERVICE").urls.length, 0);
});

test("hashtag limits: X <= 2, rich networks 8, Quora 0, brand tag first", () => {
  const topic = Array.from({ length: 30 }, (_, i) => `topic${i}`);
  assert.ok(buildHashtags("X", { brand: app, topicTags: topic }).length <= 2);
  assert.equal(buildHashtags("LINKEDIN", { brand: app, topicTags: topic }).length, 8);
  assert.equal(buildHashtags("INSTAGRAM", { brand: app, topicTags: topic }).length, 8);
  assert.equal(buildHashtags("QUORA", { brand: app, topicTags: topic }).length, 0);
  assert.equal(buildHashtags("INSTAGRAM", { brand: app, topicTags: topic })[0], "KlenzerApps");
  assert.equal(buildHashtags("X", { brand: app, topicTags: ["cleaner"] }).join(","), "KlenzerApps,cleaner");
  for (const platform of Object.keys(HASHTAG_LIMITS)) {
    assert.ok(buildHashtags(platform, { brand: app, topicTags: topic }).length <= HASHTAG_LIMITS[platform], platform);
  }
  assert.equal(brandTagFromName("Klenzer: Alarm Klock!"), "KlenzerAlarmKlock");
});

const draft = { caption: "Is your phone full again? Klenzer Storage Cleaner finds duplicate photos in seconds. Download it free today.", topicTags: ["storage", "iphonetips", "cleanup"], title: "Free up storage" };

test("platform variants: link placement and limits", () => {
  const links = selectLinks(app);
  const ig = platformVariant("INSTAGRAM", draft, app, links);
  assert.match(ig.caption, /Link in bio/);
  assert.ok(!ig.caption.includes("https://"), "no raw link in the Instagram caption");
  assert.ok(ig.firstComment?.includes("apps.apple.com"));
  assert.ok(countHashtags(ig.caption) <= 15);

  const yt = platformVariant("YOUTUBE", draft, app, links);
  assert.ok(yt.caption.includes("https://apps.apple.com/app/id1"), "YouTube description has the link");
  assert.ok(countHashtags(yt.caption) <= 8);

  const x = platformVariant("X", { ...draft, caption: draft.caption.repeat(6) }, app, links);
  assert.ok(weightedLength(x.caption) <= 280, `X caption weight ${weightedLength(x.caption)}`);
  assert.ok(countHashtags(x.caption) <= 2);
  assert.ok(x.caption.includes("https://apps.apple.com"));

  const li = platformVariant("LINKEDIN", draft, app, links);
  assert.ok(countHashtags(li.caption) <= 8);
  const none = platformVariant("INSTAGRAM", draft, app, selectLinks({ name: "A" }, "SERVICE"));
  assert.ok(!/Link in bio/.test(none.caption) && none.firstComment === undefined);
});

test("quality gate accepts a specific caption", () => {
  const result = checkCaptionQuality(draft.caption, { brand: app });
  assert.deepEqual(result.problems, []);
  assert.equal(result.ok, true);
});

test("quality gate rejects filler, short text, no brand, no CTA, placeholders", () => {
  const brand = app;
  const cases: [string, RegExp][] = [
    ["Unlock the power of your phone. Klenzer Storage Cleaner is a game-changer for everyone. Download it today and see.", /Generic phrase/],
    ["Free space now. Download.", /Too short/],
    ["Is your phone full again? Duplicate photos hide in every gallery and eat gigabytes. Download an app today and relax.", /never mentions/],
    ["Is your phone full again? Klenzer Storage Cleaner finds duplicate photos in seconds and clears app cache in one go.", /no call to action/],
    ["Is your phone full again? Klenzer Storage Cleaner finds duplicate photos in seconds. Get [link] now and enjoy more room.", /placeholder/],
    ["Hi there everyone. Klenzer Storage Cleaner is here. Download it and have fun with it all day long please.", /specific/],
    ["Storage full? Klenzer Storage Cleaner. Storage full? Klenzer Storage Cleaner. Storage full? Klenzer Storage Cleaner. Get it today now.", /repeated/],
  ];
  for (const [text, expected] of cases) {
    const result = checkCaptionQuality(text, { brand });
    assert.equal(result.ok, false, text);
    assert.ok(result.problems.some((problem) => expected.test(problem)), `${text} -> ${result.problems.join(" | ")}`);
  }
});

test("template captions always pass the gate for every brand type", () => {
  for (const type of ["YOUTUBE_CHANNEL", "VIDEO_SERIES", "COURSE", "SAAS", "MOBILE_APP", "GYM", "HOSTEL", "VILLA", "SERVICE", "OTHER"] as const) {
    for (let index = 0; index < 3; index += 1) {
      const brand: BrandProfile = { ...app, name: "Build with Samay", tagline: "Practical coding videos", valueProps: "Ship a real app in a weekend\nLearn Next.js step by step\nBuild projects you can show" };
      const text = templateCaption(brand, type, selectLinks(brand, type), index);
      const result = checkCaptionQuality(text, { brand, minLength: 60 });
      assert.equal(result.ok, true, `${type} ${index}: ${text} -> ${result.problems.join(" | ")}`);
    }
  }
});

test("prompt demands hook, benefit, CTA and carries brand facts and the link", () => {
  const prompt = buildHighValuePrompt({ brand: app, type: "MOBILE_APP", links: selectLinks(app), slots: [{ index: 0, kind: "GIF", date: "2026-12-18" }, { index: 1, kind: "VIDEO", date: "2026-12-19" }], recent: [] });
  assert.match(prompt, /concrete hook/);
  assert.match(prompt, /call to action/);
  assert.match(prompt, /Finds duplicate photos in seconds/);
  assert.match(prompt, /apps\.apple\.com/);
  assert.match(prompt, /Never invent statistics/);
});
