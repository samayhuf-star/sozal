import assert from "node:assert/strict";
import { test } from "node:test";

import { formatDayHeading, moreLabel, postCountLabel, responsiveDaySplit, splitDayPosts, visibleChipLimit } from "./calendar-overflow";

const make = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);

test("visibleChipLimit: 3 desktop, 2 mobile", () => {
  assert.equal(visibleChipLimit(true), 3);
  assert.equal(visibleChipLimit(false), 2);
});

test("splitDayPosts edge cases at mobile (2) and desktop (3)", () => {
  for (const [count, mobileHidden, desktopHidden] of [[0, 0, 0], [2, 0, 0], [3, 1, 0], [4, 2, 1], [45, 43, 42]] as const) {
    const m = splitDayPosts(make(count), 2);
    const d = splitDayPosts(make(count), 3);
    assert.equal(m.hiddenCount, mobileHidden, `mobile ${count}`);
    assert.equal(d.hiddenCount, desktopHidden, `desktop ${count}`);
    assert.equal(m.visible.length + m.hiddenCount, count);
    assert.equal(d.visible.length + d.hiddenCount, count);
  }
});

test("splitDayPosts keeps order and clamps bad limits", () => {
  assert.deepEqual(splitDayPosts(make(5), 3).visible, ["p0", "p1", "p2"]);
  assert.deepEqual(splitDayPosts(make(2), 0), { visible: [], hiddenCount: 2 });
  assert.deepEqual(splitDayPosts(make(2), -1), { visible: [], hiddenCount: 2 });
});

test("responsiveDaySplit renders 3 chips, hides the 3rd on mobile", () => {
  assert.deepEqual(responsiveDaySplit(make(3)), { chips: ["p0", "p1", "p2"], desktopHidden: 0, mobileHidden: 1, mobileVisible: 2 });
  assert.equal(responsiveDaySplit(make(45)).desktopHidden, 42);
  assert.equal(responsiveDaySplit(make(45)).mobileHidden, 43);
  assert.equal(responsiveDaySplit(make(1)).mobileHidden, 0);
  assert.equal(responsiveDaySplit(make(0)).chips.length, 0);
});

test("labels", () => {
  assert.equal(formatDayHeading("2026-12-18"), "Friday, Dec 18");
  assert.equal(postCountLabel(1), "1 post");
  assert.equal(postCountLabel(18), "18 posts");
  assert.equal(moreLabel(1, "Friday, Dec 18"), "See 1 more post on Friday, Dec 18");
  assert.equal(moreLabel(42, "Friday, Dec 18"), "See 42 more posts on Friday, Dec 18");
});
