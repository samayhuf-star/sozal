import assert from "node:assert/strict";
import test from "node:test";

import { DeleteGuard } from "./delete-guard";

test("click-through of the same click that armed step 2 never confirms", () => {
  const g = new DeleteGuard(600);
  g.arm(1000);
  // no pointerdown on the new button, click fires immediately
  assert.equal(g.click(1001, 1), false);
  assert.equal(g.click(1700, 1), false);
});

test("pointerdown before the delay elapses does not count", () => {
  const g = new DeleteGuard(600);
  g.arm(1000);
  g.pointerDown(1300);
  assert.equal(g.click(1800, 1), false);
});

test("a real separate click after the delay confirms once", () => {
  const g = new DeleteGuard(600);
  g.arm(1000);
  g.pointerDown(1700);
  assert.equal(g.click(1750, 1), true);
  g.pointerDown(1760);
  assert.equal(g.click(1770, 2), false); // double-click second click blocked
});

test("click without a matching pointerdown is rejected", () => {
  const g = new DeleteGuard(600);
  g.arm(0);
  assert.equal(g.click(5000, 1), false);
  assert.equal(g.click(5000, 0), false); // programmatic/keyboard without keydown
});

test("held key repeat cannot confirm; a fresh Enter after the delay can", () => {
  const g = new DeleteGuard(600);
  g.arm(0);
  g.keyDown(100, "Enter", false);
  assert.equal(g.click(100, 0), false);
  g.keyDown(900, "Enter", true);
  assert.equal(g.click(900, 0), false);
  g.keyDown(1000, "Enter", false);
  assert.equal(g.click(1000, 0), true);
});

test("pointer press cannot be completed by a keyboard click and vice versa", () => {
  const g = new DeleteGuard(600);
  g.arm(0);
  g.pointerDown(1000);
  assert.equal(g.click(1000, 0), false);
  g.keyDown(1100, " ", false);
  assert.equal(g.click(1100, 1), false);
});

test("re-arming resets state; release allows retry after failure", () => {
  const g = new DeleteGuard(600);
  g.arm(0);
  g.pointerDown(700);
  assert.equal(g.click(700, 1), true);
  g.release();
  g.pointerDown(800);
  assert.equal(g.click(800, 1), true);
  g.arm(1000);
  g.pointerDown(1100);
  assert.equal(g.click(1100, 1), false);
});
