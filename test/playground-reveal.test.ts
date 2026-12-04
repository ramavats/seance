/**
 * The reveal: the divergence as two numbers and one line of why
 * (playground/src/reveal.ts).
 *
 * This is the one piece of the page that is allowed to raise its voice, so what
 * it says has to come from the run rather than from the demo script. The run
 * below is the same `compare(dead, naive, seed 42)` the worker holds, and the
 * assertions are that the reveal quotes that run's own figures — the
 * spreadsheet's −41 against the rewrite's −40 — and that the sentence under
 * them names the rounding tie that produced them, −40.5, which is recovered
 * from the two answers rather than typed in.
 *
 * The property is about restraint: an explanation is only offered when the
 * figures actually show a tie broken away from zero. Anything else gets the two
 * numbers and no story.
 *
 * **Validates: Requirements 2.2, 4.1**
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import { openCapsule } from "../src/core/load.js";
import { compare, DEFAULT_SEED, type OutputDiff } from "../src/diff/compare.js";
import { naive } from "../examples/naive-cases.js";
import { figure, revealFor } from "../playground/src/reveal.js";

const oracle = openCapsule("capsules/pumpkin-pricing");
const outputs = oracle.manifest.outputs;

const seance = compare(oracle, naive, { seed: DEFAULT_SEED, numRuns: 2000 });

test("the demo's premise: seed 42 still finds the lie", () => {
  assert.equal(seance.ok, false);
  assert.ok(seance.diffs.length > 0);
});

test("the reveal quotes the run's own two numbers", () => {
  const reveal = revealFor(outputs, seance.diffs);
  assert.ok(reveal, "a failing run must have something to reveal");
  // The figures are the ones the table shows, with a real minus sign.
  assert.equal(reveal.output, "damageCredit");
  assert.equal(reveal.dead, "\u221241");
  assert.equal(reveal.rewrite, "\u221240");
});

test("the line under them names the tie the two answers came from", () => {
  const reveal = revealFor(outputs, seance.diffs);
  assert.equal(reveal?.why, "Excel rounds \u221240.5 away from zero. JavaScript doesn't.");
});

test("nothing to reveal when the two systems agreed", () => {
  assert.equal(revealFor(outputs, []), null);
});

test("a numeric disagreement is preferred, because the reveal is for figures", () => {
  const diffs: OutputDiff[] = [
    { output: "freeShipping", cell: "B16", dead: true, replacement: false },
    { output: "orderTotal", cell: "B14", dead: 12, replacement: 11 },
  ];
  assert.equal(revealFor(outputs, diffs)?.output, "orderTotal");
});

test("a disagreement with no numbers in it still reveals, without a story", () => {
  const diffs: OutputDiff[] = [{ output: "freeShipping", cell: "B16", dead: true, replacement: false }];
  const reveal = revealFor(outputs, diffs);
  assert.equal(reveal?.dead, "TRUE");
  assert.equal(reveal?.rewrite, "FALSE");
  assert.equal(reveal?.why, undefined);
});

test("property: the rounding line appears only when the figures show a tie broken away from zero", () => {
  fc.assert(
    fc.property(fc.integer({ min: -500, max: 500 }), fc.integer({ min: -500, max: 500 }), (dead, replacement) => {
      const diffs: OutputDiff[] = [{ output: "orderTotal", cell: "B14", dead, replacement }];
      const reveal = revealFor(outputs, diffs)!;
      const awayFromZero = Math.abs(dead - replacement) === 1 && Math.abs(dead) > Math.abs(replacement);
      if (!awayFromZero) {
        assert.equal(reveal.why, undefined, `${dead} vs ${replacement} is not a tie broken away from zero`);
        return;
      }
      // The tie is the midpoint, and the midpoint is what Excel rounded.
      const tie = (dead + replacement) / 2;
      assert.equal(reveal.why, `Excel rounds ${figure(String(tie))} away from zero. JavaScript doesn't.`);
      assert.ok(reveal.why.includes(".5"), reveal.why);
    }),
    { numRuns: 400 },
  );
});

test("figures are set with a real minus sign, not a hyphen", () => {
  assert.equal(figure("-41"), "\u221241");
  assert.equal(figure("41"), "41");
  // Not a blanket replacement: a hyphen inside a value stays a hyphen.
  assert.equal(figure("2024-11-01"), "2024-11-01");
});
