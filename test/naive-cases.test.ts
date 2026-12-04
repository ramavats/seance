/**
 * The demo's premise, as a test: the rewrite passes its two hand-picked unit
 * tests (playground Requirement 2.1) and still disagrees with the dead system
 * somewhere (Requirement 2.2). If either half stopped being true, the
 * playground would be showing a story the code no longer tells.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { openCapsule } from "../src/core/load.js";
import { compare, DEFAULT_SEED } from "../src/diff/compare.js";
import { HAND_PICKED_CASES, naive, runHandPickedCases } from "../examples/naive-cases.js";

const dead = openCapsule("capsules/pumpkin-pricing");

test("the naive rewrite passes both hand-picked unit tests", () => {
  const results = runHandPickedCases(dead);
  assert.equal(results.length, 2);
  for (const result of results) {
    assert.equal(result.passed, true, `${result.name} failed: ${JSON.stringify(result.diffs)}`);
    assert.deepEqual(result.diffs, []);
  }
});

test("each hand-picked case supplies every input the capsule declares", () => {
  const declared = dead.manifest.inputs.map((i) => i.name).sort();
  for (const unitCase of HAND_PICKED_CASES) {
    assert.deepEqual(Object.keys(unitCase.inputs).sort(), declared, unitCase.name);
  }
});

test("the séance finds the rewrite out at seed 42, and reports a reproducible counterexample", () => {
  const result = compare(dead, naive, { seed: DEFAULT_SEED });
  assert.equal(result.ok, false, "the naive rewrite no longer diverges; the demo has no moment");
  assert.equal(result.seed, DEFAULT_SEED);
  assert.ok(result.counterexample, "no counterexample to show");
  assert.ok(result.diffs.length > 0);

  const again = compare(dead, naive, { seed: DEFAULT_SEED });
  assert.deepEqual(again.counterexample, result.counterexample);
  assert.equal(again.runs, result.runs);
});
