import assert from "node:assert/strict";
import test from "node:test";
import { findRepeats } from "./repeat-post";

const earlier = [{ id: "p1", caption: "Big sale today! Visit https://a.example/x", accountIds: ["a1"] }];

test("the same text with other punctuation and link is a repeat on the same account", () => {
  assert.equal(findRepeats("big sale today - visit https://b.example/y", ["a1"], earlier).length, 1);
});

test("the same text on a different account is not a repeat", () => {
  assert.equal(findRepeats("Big sale today! Visit", ["a2"], earlier).length, 0);
});

test("a different text is not a repeat", () => {
  assert.equal(findRepeats("New feature: dark mode is here", ["a1"], earlier).length, 0);
});

test("an empty caption is never a repeat", () => {
  assert.equal(findRepeats("   ", ["a1"], earlier).length, 0);
});
