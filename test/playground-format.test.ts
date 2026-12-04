/**
 * How the playground shows the dead system's answers (playground/src/format.ts).
 *
 * The oracle answers in the spreadsheet's own terms: a date is a serial number,
 * a failure is an error object, an empty cell is null. The screen has to show
 * all three as themselves. The property that carries the most weight is that
 * every answer renders as something: a blank cell must read "(blank)", because
 * an answer rendered as an empty string looks like a page that failed to load.
 *
 * **Validates: Requirements 1.1**
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import type { CapsuleOutput, CellOutput } from "../src/core/capsule.js";
import { isoToSerial } from "../src/core/oracle.js";
import { openCapsule } from "../src/core/load.js";
import { BLANK_DISPLAY, formatNumber, formatOutput } from "../playground/src/format.js";

const oracle = openCapsule("capsules/pumpkin-pricing");
const spec = (name: string): CapsuleOutput => oracle.manifest.outputs.find((o) => o.name === name)!;

test("a date output is shown as a date, not as the serial number it really is", () => {
  assert.equal(formatOutput(spec("paymentDue"), isoToSerial("2024-11-30")), "2024-11-30");
});

test("a boolean output speaks the spreadsheet's language", () => {
  assert.equal(formatOutput(spec("freeShipping"), true), "TRUE");
  assert.equal(formatOutput(spec("freeShipping"), false), "FALSE");
});

test("a spreadsheet error is shown as the error, not as an object", () => {
  assert.equal(formatOutput(spec("orderTotal"), { error: "#DIV/0!" }), "#DIV/0!");
});

test("a blank cell is shown as blank, visibly", () => {
  assert.equal(formatOutput(spec("orderTotal"), null), BLANK_DISPLAY);
  assert.equal(formatOutput(spec("orderTotal"), ""), BLANK_DISPLAY);
});

test("binary-float noise is not shown as an answer", () => {
  // The engine compares at 15 significant digits, so the display matches it:
  // showing 0.30000000000000004 would make a correct answer look broken.
  assert.equal(formatNumber(0.1 + 0.2), "0.3");
  assert.equal(formatNumber(510), "510");
  assert.equal(formatNumber(-11), "-11");
  assert.equal(formatNumber(1234.56), "1234.56");
});

test("every answer the dead system actually gives renders as a non-empty string", () => {
  const answers = oracle.ask({
    quantity: 1200,
    unitPrice: 4.25,
    tier: "silver",
    orderDate: "2024-01-31",
    returnedUnits: 3,
  });
  for (const output of oracle.manifest.outputs) {
    const shown = formatOutput(output, answers[output.name]);
    assert.ok(shown.length > 0, `${output.name} rendered as nothing`);
    assert.ok(!shown.includes("[object"), `${output.name} rendered as ${shown}`);
  }
  // The date output reads as a date on the real answer, not only on a made-up serial.
  assert.match(String(formatOutput(spec("paymentDue"), answers.paymentDue)), /^\d{4}-\d{2}-\d{2}$/);
});

test("property: no cell value renders as nothing, whatever its shape", () => {
  const anyOutput: fc.Arbitrary<CellOutput> = fc.oneof(
    fc.double({ noDefaultInfinity: true, noNaN: true }),
    fc.integer(),
    fc.string(),
    fc.boolean(),
    fc.constant(null),
    fc.record({ error: fc.constantFrom("#DIV/0!", "#VALUE!", "#NAME?", "#REF!") }),
  );
  fc.assert(
    fc.property(fc.constantFrom(...oracle.manifest.outputs), anyOutput, (output, value) => {
      const shown = formatOutput(output, value);
      assert.equal(typeof shown, "string");
      assert.ok(shown.length > 0);
      assert.ok(!shown.includes("[object"));
    }),
    { numRuns: 500, seed: 42 },
  );
});

test("property: a number shown is the number computed, to the precision Excel carries", () => {
  fc.assert(
    fc.property(fc.integer({ min: -10_000_000, max: 10_000_000 }), (cents) => {
      const value = cents / 100;
      const shown = formatOutput(spec("orderTotal"), value);
      assert.equal(Number(shown), value, `${value} was shown as ${shown}`);
    }),
    { numRuns: 500, seed: 42 },
  );
});
