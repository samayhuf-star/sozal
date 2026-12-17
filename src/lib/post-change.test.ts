import assert from "node:assert/strict";
import test from "node:test";

import { captionVariants, creativeFromCaption, currentFormat, formatSwitch, isChangeable, lastUndoableChange } from "./post-change";

test("only drafts and scheduled posts can be changed", () => {
  assert.equal(isChangeable("DRAFT"), true);
  assert.equal(isChangeable("SCHEDULED"), true);
  for (const status of ["PUBLISHED", "PUBLISHING", "PARTIAL", "FAILED"]) assert.equal(isChangeable(status), false);
});

test("caption variants: main first, platform versions after, no duplicates", () => {
  const variants = captionVariants({ caption: "Main", targets: [{ platform: "X", captionOverride: "Short" }, { platform: "INSTAGRAM", captionOverride: "Main" }, { platform: "LINKEDIN", captionOverride: null }] });
  assert.deepEqual(variants.map((v) => v.text), ["Main", "Short"]);
  assert.equal(variants[1].label, "X version");
});

test("format switch rules", () => {
  assert.equal(formatSwitch("GIF", ["X", "FACEBOOK"]).output, "gif");
  assert.equal(formatSwitch("GIF", ["X", "INSTAGRAM"]).output, "loop-mp4");
  assert.equal(formatSwitch("REEL", ["INSTAGRAM", "YOUTUBE"]).allowed, true);
  const bad = formatSwitch("REEL", ["INSTAGRAM", "QUORA"]);
  assert.equal(bad.allowed, false);
  assert.match(bad.reason ?? "", /QUORA/);
  assert.equal(formatSwitch("GIF", []).allowed, false);
});

test("current format from media names", () => {
  assert.equal(currentFormat([{ filename: "post-01.gif", contentType: "image/gif", kind: "IMAGE" }]), "GIF");
  assert.equal(currentFormat([{ filename: "post-01-loop.mp4", contentType: "video/mp4", kind: "VIDEO" }]), "GIF");
  assert.equal(currentFormat([{ filename: "post-02-reel.mp4", contentType: "video/mp4", kind: "VIDEO" }]), "REEL");
  assert.equal(currentFormat([]), "OTHER");
});

test("undo picks the newest change that was not undone", () => {
  const at = (n: number) => new Date(2026, 11, 17, 10, n);
  const records = [
    { id: "a", action: "post.change", metadata: {}, createdAt: at(1) },
    { id: "b", action: "post.change", metadata: {}, createdAt: at(2) },
    { id: "u1", action: "post.change.undo", metadata: { undoOf: "b" }, createdAt: at(3) },
  ];
  assert.equal(lastUndoableChange(records)?.id, "a");
  assert.equal(lastUndoableChange([...records, { id: "u2", action: "post.change.undo", metadata: { undoOf: "a" }, createdAt: at(4) }]), null);
  assert.equal(lastUndoableChange([]), null);
});

test("creative text from a caption", () => {
  const out = creativeFromCaption("Is your phone full? Klenzer finds duplicates. Download it free. #tips https://x.example", null, 2);
  assert.equal(out.hook, "Is your phone full?");
  assert.equal(out.scenes.length, 2);
  assert.equal(creativeFromCaption("One. Two.", "My title", 3).hook, "My title");
});
