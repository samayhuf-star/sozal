import assert from "node:assert/strict";
import test from "node:test";

import { beatTimes, musicFilterGraph, musicPlan } from "./audio";
import { BPM_RANGE, bpmForSeed } from "./spec";

test("beat times follow the tempo", () => {
  const beats = beatTimes(120, 4);
  assert.deepEqual(beats, [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]);
  assert.equal(beatTimes(128, 15).length, 32);
});

test("tempo for every seed is 120-140 BPM", () => {
  for (let seed = 0; seed < 200; seed += 1) {
    const bpm = bpmForSeed(seed);
    assert.ok(bpm >= BPM_RANGE.min && bpm <= BPM_RANGE.max);
  }
});

test("music plan is deterministic and the graph has kick, hat, bass, arp, ducking and fades", () => {
  assert.deepEqual(musicPlan(5), musicPlan(5));
  const graph = musicFilterGraph({ durationSec: 15, bpm: 128, seed: 5 }).join(";");
  for (const part of ["sidechaincompress", "highpass", "afade=t=in", "afade=t=out", "alimiter"]) assert.ok(graph.includes(part), part);
  assert.ok(graph.includes("st=13.500"), "fade-out starts 1.5 s before the end");
});
