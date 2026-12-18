import assert from "node:assert/strict";
import test from "node:test";

import { addHashtags, cleanTags, countHashtags, extractHashtags, hashtagLimit, limitTags, removeHashtags } from "./hashtags";

test("limits match the house rules", () => {
  assert.equal(hashtagLimit("X"), 2);
  assert.equal(hashtagLimit("INSTAGRAM"), 15);
  assert.equal(hashtagLimit("LINKEDIN"), 8);
  assert.equal(hashtagLimit("QUORA"), 0);
});

test("extract ignores url fragments and duplicates", () => {
  assert.deepEqual(extractHashtags("Hi #Gym #gym https://x.com/a#frag #Fit_1"), ["Gym", "Fit_1"]);
  assert.equal(countHashtags("no tags"), 0);
});

test("cleanTags strips # and punctuation and dedupes", () => {
  assert.deepEqual(cleanTags(["#AI", "ai", "mobile-app", " ", "#"]), ["AI", "mobileapp"]);
  assert.deepEqual(limitTags("X", ["a", "b", "c"]), ["a", "b"]);
});

test("addHashtags joins a trailing tag line and respects the cap", () => {
  assert.equal(addHashtags("Great app.", ["fit"]).text, "Great app.\n\n#fit");
  assert.equal(addHashtags("Great app.\n\n#fit", ["gym"]).text, "Great app.\n\n#fit #gym");
  const capped = addHashtags("Hello #one", ["two", "three"], 2);
  assert.equal(capped.text, "Hello #one\n\n#two");
  assert.deepEqual(capped.added, ["two"]);
  assert.equal(addHashtags("Hello #one", ["ONE"]).added.length, 0);
});

test("removeHashtags tidies the leftovers", () => {
  assert.equal(removeHashtags("Hello #a world #b", ["a"]).text, "Hello world #b");
  assert.equal(removeHashtags("Hello\n\n#a #b", ["a", "b"]).text, "Hello");
  assert.equal(removeHashtags("Hello #ab", ["a"]).text, "Hello #ab");
});
