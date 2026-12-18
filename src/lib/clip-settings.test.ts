import assert from "node:assert/strict";
import test from "node:test";

import { DEFAULT_CLIP_SETTINGS, MAX_SECONDS_OPTIONS, minForMax, normalizeClipSettings } from "./clip-settings";

test("defaults are <30s Shorts with every enhancement on", () => {
  assert.deepEqual(normalizeClipSettings({}), { targetClips: 5, minSeconds: 12, maxSeconds: 29, captions: true, fastMusic: true, hypergraphics: true, autoThumbnail: true });
  assert.deepEqual(DEFAULT_CLIP_SETTINGS, normalizeClipSettings({}));
  assert.deepEqual([...MAX_SECONDS_OPTIONS], [20, 25, 29, 45, 60]);
});

test("min and max are clamped and max stays >= min + 5", () => {
  assert.equal(normalizeClipSettings({ minSeconds: 1 }).minSeconds, 8);
  assert.equal(normalizeClipSettings({ minSeconds: 500, maxSeconds: 20 }).minSeconds, 90);
  assert.equal(normalizeClipSettings({ minSeconds: 500, maxSeconds: 20 }).maxSeconds, 95);
  assert.equal(normalizeClipSettings({ maxSeconds: 5 }).maxSeconds, 17);
  assert.equal(normalizeClipSettings({ maxSeconds: 999 }).maxSeconds, 180);
  assert.equal(normalizeClipSettings({ minSeconds: Number.NaN, maxSeconds: Number.NaN }).maxSeconds, 29);
});

test("toggles can be switched off explicitly", () => {
  const s = normalizeClipSettings({ fastMusic: false, captions: false });
  assert.equal(s.fastMusic, false);
  assert.equal(s.captions, false);
  assert.equal(s.hypergraphics, true);
});

test("minForMax keeps 12s unless the max is too close", () => {
  assert.equal(minForMax(29), 12);
  assert.equal(minForMax(20), 12);
  assert.equal(minForMax(15), 10);
});
