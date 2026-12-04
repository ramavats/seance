/**
 * Proof of the demo moment: the naive rewrite passes hand-picked examples,
 * then property-based testing against the dead spreadsheet finds where it lies.
 *
 *   npm run naive
 *
 * This used to be a hand-written spike with its own generators. It now runs on
 * the real engine from .kiro/specs/differential-testing: the inputs come from
 * the capsule's own declarations (`inputsArbitrary` inside `compare`), the
 * comparison honours each output's type and tolerance, and the failing input is
 * shrunk to its minimal form. The same code path `npm run compare` uses, aimed
 * at the naive rewrite.
 */
import { openCapsule } from "../src/core/load.js";
import { compare, DEFAULT_SEED } from "../src/diff/compare.js";
import { naive, runHandPickedCases } from "./naive-cases.js";

const dead = openCapsule("capsules/pumpkin-pricing");

// 1. The unit tests a developer would write. They pass. The playground shows
//    these same two cases in the browser (playground Requirement 2.1).
for (const unitCase of runHandPickedCases(dead, naive)) {
  console.log(`unit test: ${unitCase.name} -> ${unitCase.passed ? "PASS" : "FAIL"}`);
}

// 2. Property: for every input the dead system accepted, the rewrite answers
//    what the dead system answered. Seed 42 is the demo seed.
const result = compare(dead, naive, { seed: DEFAULT_SEED });

if (result.ok) {
  console.log(`\nproperty-based test passed: no divergence in ${result.runs} inputs (seed ${result.seed})`);
} else {
  console.log(
    `\nproperty-based test FAILED after ${result.runs} inputs (seed ${result.seed}), shrunk ${result.shrinks ?? 0} times. Minimal input:`,
  );
  console.log(" ", JSON.stringify(result.counterexample));
  for (const diff of result.diffs) {
    console.log(
      `  ${diff.output} (${diff.cell}): dead system says ${JSON.stringify(diff.dead)}, rewrite says ${JSON.stringify(diff.replacement)}`,
    );
  }
}
