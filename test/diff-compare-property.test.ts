/**
 * Property tests of the comparer itself (src/diff/compare.ts).
 *
 * Everything else in the project trusts this one function: a divergence it
 * misses is a lie that ships, and a divergence it invents sends an analyst
 * hunting a quirk that does not exist. So it is tested from both sides.
 *
 * Property A: the dead system compared with itself never diverges, for any
 * seed. No false positives.
 *
 * Property B: moving a single numeric output by 0.01 always diverges, and the
 * report names that output with the dead system's value and the replacement's.
 * No false negatives, and the report is usable (Requirement 2.3).
 *
 * Two cases where a 0.01 move legitimately agrees are asserted explicitly
 * rather than left looking like a missed divergence: an output that declares a
 * tolerance of 0.01 or more, and a date output, which is compared as an ISO
 * string, so a hundredth of a day is still the same day (Requirement 2.2).
 *
 * **Validates: Requirements 2.1, 2.3**
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import type { CapsuleOutput, CellInput, CellOutput } from "../src/core/capsule.js";
import { openCapsule } from "../src/core/load.js";
import { compare, type DeadSystem, type Implementation } from "../src/diff/compare.js";

const oracle = openCapsule("capsules/pumpkin-pricing");
const dead: DeadSystem = { manifest: oracle.manifest, ask: (inputs) => oracle.ask(inputs) };
const inputNames = oracle.manifest.inputs.map((i) => i.name).sort();

/** The smallest money difference the capsule's outputs can carry: one cent. */
const PERTURBATION = 0.01;
/** Inputs generated inside each comparison. Each property repeats it across seeds. */
const RUNS_PER_COMPARE = 50;

/** The dead system standing in as its own replacement. */
const itself: Implementation = (inputs) => oracle.ask(inputs);

/** One output moved by 0.01; every other answer copied from the dead system. */
function perturbing(name: string, by = PERTURBATION): Implementation {
  return (inputs) => {
    const answers: Record<string, CellOutput> = { ...oracle.ask(inputs) };
    const value = answers[name];
    // A boolean, a text value or a spreadsheet error has no number to move.
    if (typeof value === "number") answers[name] = value + by;
    return answers;
  };
}

/** The same dead system, but with one output declaring a tolerance. */
function withTolerance(name: string, tolerance: number): DeadSystem {
  return {
    manifest: {
      ...oracle.manifest,
      outputs: oracle.manifest.outputs.map((o) => (o.name === name ? { ...o, tolerance } : o)),
    },
    ask: (inputs) => oracle.ask(inputs),
  };
}

/**
 * Which outputs answer with a number at all, asked rather than assumed. A date
 * output answers with an Excel serial, so it lands in here too and is split out
 * below.
 */
const probe: Record<string, CellInput> = {
  quantity: 1200,
  unitPrice: 4.25,
  tier: "silver",
  orderDate: "2024-01-31",
  returnedUnits: 3,
};
const probeAnswers = oracle.ask(probe);
const numericOutputs = oracle.manifest.outputs.filter((o) => typeof probeAnswers[o.name] === "number");

/**
 * A 0.01 move in this output must be visible to the comparer: it is not a date
 * (compared as ISO strings) and its tolerance is strictly smaller than the move.
 * A tolerance of exactly 0.01 is deliberately left out; see the float-edge test
 * below.
 */
function perturbationIsVisible(spec: CapsuleOutput): boolean {
  return spec.type !== "date" && (spec.tolerance ?? 0) < PERTURBATION;
}

const visibleOutputs = numericOutputs.filter(perturbationIsVisible);
const dateOutputs = numericOutputs.filter((o) => o.type === "date");
const nonNumericOutputs = oracle.manifest.outputs.filter((o) => typeof probeAnswers[o.name] !== "number");

test("the capsule still offers numeric and date outputs to perturb", () => {
  // Guards the two properties below: neither says anything if there is nothing to move.
  assert.ok(visibleOutputs.length > 0, "no numeric output with a visible 0.01 difference");
  assert.ok(dateOutputs.length > 0, "no date output to check ISO comparison against");
});

test("Property A: comparing the dead system with itself never diverges, on any seed", () => {
  fc.assert(
    fc.property(fc.integer(), (seed) => {
      const result = compare(dead, itself, { numRuns: RUNS_PER_COMPARE, seed });
      assert.deepEqual(result.diffs, [], `seed ${seed} invented a divergence`);
      assert.equal(result.ok, true);
      assert.equal(result.counterexample, undefined);
      assert.equal(result.threw, undefined);
      assert.equal(result.excluded, 0);
      // Requirement 2.5: the seed is reported back exactly as given.
      assert.equal(result.seed, seed);
      assert.equal(result.runs, RUNS_PER_COMPARE);
    }),
    { numRuns: 20, seed: 42 },
  );
});

test("Property B: moving one numeric output by 0.01 always diverges, and the report names it", () => {
  fc.assert(
    fc.property(fc.constantFrom(...visibleOutputs.map((o) => o.name)), fc.integer(), (name, seed) => {
      const spec = oracle.manifest.outputs.find((o) => o.name === name)!;
      const result = compare(dead, perturbing(name), { numRuns: RUNS_PER_COMPARE, seed });

      assert.equal(result.ok, false, `moving ${name} by ${PERTURBATION} went unnoticed (seed ${seed})`);
      // Requirement 2.3: the shrunk minimal input, in full.
      assert.deepEqual(Object.keys(result.counterexample ?? {}).sort(), inputNames);
      // Only the output we moved is reported, with the cell it lives in.
      assert.deepEqual(
        result.diffs.map((d) => d.output),
        [name],
      );
      const diff = result.diffs[0];
      assert.equal(diff.cell, spec.cell);
      // Requirement 2.3: both values, the dead system's and the replacement's.
      assert.equal(typeof diff.dead, "number");
      assert.equal(diff.replacement, (diff.dead as number) + PERTURBATION);
    }),
    { numRuns: 24, seed: 42 },
  );
});

test("a declared tolerance of 0.05 absorbs the same 0.01 move", () => {
  for (const spec of visibleOutputs) {
    const result = compare(withTolerance(spec.name, 0.05), perturbing(spec.name), {
      numRuns: RUNS_PER_COMPARE,
      seed: 42,
    });
    assert.equal(result.ok, true, `${spec.name}: a 0.01 move was reported despite a 0.05 tolerance`);
  }
});

test("a tolerance smaller than the move still reports it", () => {
  const { name } = visibleOutputs[0];
  assert.equal(compare(withTolerance(name, 0.009), perturbing(name), { numRuns: RUNS_PER_COMPARE, seed: 42 }).ok, false);
});

test("a tolerance of exactly 0.01 sits on a binary-float edge, so it is not relied on", () => {
  // Adding one cent to a binary float does not move it by exactly one cent:
  // 5100.01 - 5100 is 0.010000000000218, which a tolerance of exactly 0.01
  // rejects, while 199.51 - 199.5 is 0.009999999999991, which it accepts.
  // The comparer is right either way; the perturbation is what is inexact. So
  // `perturbationIsVisible` claims nothing at the boundary, and the absorbing
  // case above uses a tolerance comfortably clear of it.
  assert.ok(5100.01 - 5100 > 0.01);
  assert.ok(199.51 - 199.5 < 0.01);
});

test("a 0.01 move in a date output is the same day, so the two sides agree", () => {
  for (const spec of dateOutputs) {
    const result = compare(dead, perturbing(spec.name), { numRuns: RUNS_PER_COMPARE, seed: 42 });
    assert.equal(result.ok, true, `${spec.name}: a hundredth of a day was reported as a different date`);
  }
  // A whole day apart is a real divergence, and is reported as two ISO dates.
  const spec = dateOutputs[0];
  const result = compare(dead, perturbing(spec.name, 1), { numRuns: RUNS_PER_COMPARE, seed: 42 });
  assert.equal(result.ok, false);
  assert.deepEqual(
    result.diffs.map((d) => d.output),
    [spec.name],
  );
  assert.match(String(result.diffs[0].dead), /^\d{4}-\d{2}-\d{2}$/);
  assert.match(String(result.diffs[0].replacement), /^\d{4}-\d{2}-\d{2}$/);
  assert.notEqual(result.diffs[0].dead, result.diffs[0].replacement);
});

test("an output with no number to move leaves the two sides in agreement", () => {
  for (const spec of nonNumericOutputs) {
    const result = compare(dead, perturbing(spec.name), { numRuns: RUNS_PER_COMPARE, seed: 42 });
    assert.equal(result.ok, true, `${spec.name}: perturbing a non-numeric output changed the verdict`);
  }
});
