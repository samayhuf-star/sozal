import assert from "node:assert/strict";
import { test } from "node:test";

import { parseByteRange } from "./media-range";

const TOTAL = 3969841;

test("no Range header serves the full file", () => {
  assert.deepEqual(parseByteRange(null, TOTAL), { kind: "full" });
  assert.deepEqual(parseByteRange("", TOTAL), { kind: "full" });
});

test("unknown range unit is ignored (200)", () => {
  assert.deepEqual(parseByteRange("items=0-5", TOTAL), { kind: "full" });
});

test("multiple ranges fall back to the full file", () => {
  assert.deepEqual(parseByteRange("bytes=0-1,5-6", TOTAL), { kind: "full" });
});

test("bytes=start-end", () => {
  assert.deepEqual(parseByteRange("bytes=0-1023", TOTAL), { kind: "partial", start: 0, end: 1023 });
});

test("iOS Safari probe bytes=0-1", () => {
  assert.deepEqual(parseByteRange("bytes=0-1", TOTAL), { kind: "partial", start: 0, end: 1 });
});

test("end beyond the file is clamped to total - 1", () => {
  assert.deepEqual(parseByteRange(`bytes=10-${TOTAL + 500}`, TOTAL), { kind: "partial", start: 10, end: TOTAL - 1 });
});

test("open-ended bytes=start-", () => {
  assert.deepEqual(parseByteRange("bytes=100-", TOTAL), { kind: "partial", start: 100, end: TOTAL - 1 });
  assert.deepEqual(parseByteRange(`bytes=${TOTAL - 1}-`, TOTAL), { kind: "partial", start: TOTAL - 1, end: TOTAL - 1 });
});

test("suffix bytes=-N returns the last N bytes", () => {
  assert.deepEqual(parseByteRange("bytes=-500", TOTAL), { kind: "partial", start: TOTAL - 500, end: TOTAL - 1 });
});

test("suffix larger than the file returns the whole file as 206", () => {
  assert.deepEqual(parseByteRange(`bytes=-${TOTAL + 10}`, TOTAL), { kind: "partial", start: 0, end: TOTAL - 1 });
});

test("unit and whitespace are case/space tolerant", () => {
  assert.deepEqual(parseByteRange(" Bytes = 0 - 1 ", TOTAL), { kind: "partial", start: 0, end: 1 });
});

test("start at or past the end is unsatisfiable", () => {
  assert.deepEqual(parseByteRange(`bytes=${TOTAL}-`, TOTAL), { kind: "unsatisfiable" });
  assert.deepEqual(parseByteRange("bytes=999999999-", TOTAL), { kind: "unsatisfiable" });
});

test("start > end is unsatisfiable", () => {
  assert.deepEqual(parseByteRange("bytes=10-5", TOTAL), { kind: "unsatisfiable" });
});

test("zero suffix is unsatisfiable", () => {
  assert.deepEqual(parseByteRange("bytes=-0", TOTAL), { kind: "unsatisfiable" });
});

test("malformed byte ranges are unsatisfiable", () => {
  for (const bad of ["bytes=", "bytes=-", "bytes=abc-def", "bytes=1-2-3", "bytes=1.5-3"]) {
    assert.deepEqual(parseByteRange(bad, TOTAL), { kind: "unsatisfiable" }, bad);
  }
});

test("any range on an empty file is unsatisfiable", () => {
  assert.deepEqual(parseByteRange("bytes=0-", 0), { kind: "unsatisfiable" });
  assert.deepEqual(parseByteRange(null, 0), { kind: "full" });
});
