import { test } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import type { CapsuleInput, CapsuleManifest, CellInput } from "../src/core/capsule.js";
import { arbitraryFor, boundaryValuesFor, declaredThresholds, inputsArbitrary, isValidValue } from "../src/diff/arbitraries.js";
import { openCapsule } from "../src/core/load.js";

const manifest = openCapsule("capsules/pumpkin-pricing").manifest;
const input = (name: string): CapsuleInput => manifest.inputs.find((i) => i.name === name)!;

/** Fixed seed: these assertions must mean the same thing on every machine. */
const sample = (arb: fc.Arbitrary<CellInput>, numRuns = 2000) => fc.sample(arb, { numRuns, seed: 42 });

test("an integer input only generates integers inside its declared bounds", () => {
  for (const v of sample(arbitraryFor(input("quantity")))) {
    assert.equal(typeof v, "number");
    assert.ok(Number.isInteger(v as number), `${v} is not an integer`);
    assert.ok((v as number) >= 1 && (v as number) <= 5000, `${v} is out of bounds`);
  }
});

test("a number input stays inside its declared bounds", () => {
  for (const v of sample(arbitraryFor(input("unitPrice")))) {
    assert.equal(typeof v, "number");
    assert.ok((v as number) >= 0.5 && (v as number) <= 40, `${v} is out of bounds`);
  }
});

test("a text input only generates values the dead system accepted", () => {
  const seen = new Set(sample(arbitraryFor(input("tier"))));
  assert.deepEqual([...seen].sort((a, b) => String(a).localeCompare(String(b))), ["gold", "silver", null].sort((a, b) => String(a).localeCompare(String(b))));
});

test("a text input with no blank allowed never generates blank", () => {
  const strict: CapsuleInput = { name: "tier", cell: "B4", type: "text", options: ["gold", "silver"] };
  for (const v of sample(arbitraryFor(strict), 200)) assert.ok(v === "gold" || v === "silver");
});

test("a date input only generates real dates inside its declared range", () => {
  for (const v of sample(arbitraryFor(input("orderDate")))) {
    assert.match(String(v), /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(String(v) >= "2019-01-01" && String(v) <= "2024-10-31", `${v} is out of range`);
    assert.equal(new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10), v, `${v} is not a real date`);
  }
});

test("a boolean input generates both values", () => {
  const seen = new Set(sample(arbitraryFor({ name: "paid", cell: "B7", type: "boolean" }), 100));
  assert.deepEqual([...seen].sort(), [false, true]);
});

test("boundaries include the declared min and max, and blank when allowed", () => {
  assert.ok(boundaryValuesFor(input("quantity")).includes(1));
  assert.ok(boundaryValuesFor(input("quantity")).includes(5000));
  // Blank comes first: shrinking should land on the most minimal case.
  assert.equal(boundaryValuesFor(input("tier"))[0], null);
});

test("boundaries include rounding halves at the declared decimals", () => {
  const halves = boundaryValuesFor(input("unitPrice")).filter((v) => typeof v === "number" && v * 2 === Math.round(v * 2) && !Number.isInteger(v));
  assert.ok(halves.length > 0, "no x.5 values offered for a 2-decimal money input");
  // One digit finer than declared too: ROUND(1.005, 2) is where engines disagree.
  assert.ok(boundaryValuesFor(input("unitPrice")).some((v) => typeof v === "number" && Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-9 && v * 100 !== Math.round(v * 100)));
});

test("boundaries include month ends and 29 February", () => {
  const dates = boundaryValuesFor(input("orderDate")) as string[];
  assert.ok(dates.includes("2024-02-29"), "29 Feb 2024 not offered");
  assert.ok(dates.includes("2020-02-29"), "29 Feb 2020 not offered");
  assert.ok(dates.includes("2019-11-30"), "a 30-day month end not offered");
  assert.ok(dates.includes("2023-12-31"), "a year end not offered");
});

test("an integer input is never offered a half", () => {
  for (const v of boundaryValuesFor(input("returnedUnits"))) {
    if (typeof v === "number") assert.ok(Number.isInteger(v), `${v} is not an integer`);
  }
});

test("boundaries are hit far more often than chance", () => {
  // A uniform integer in 1..5000 picks the minimum about once in 5000 runs.
  const values = sample(arbitraryFor(input("quantity")));
  const edges = values.filter((v) => v === 1 || v === 5000).length;
  assert.ok(edges >= 10, `only ${edges} of ${values.length} runs hit an edge`);
});

test("quirk examples become permanent thresholds for their input", () => {
  const withQuirk: CapsuleManifest = {
    ...manifest,
    quirks: [{ id: "round-half-away", summary: "ROUND(-10.5) is -11", ruling: "undecided", example: { quantity: 1, unitPrice: 7, returnedUnits: 3 } }],
  };
  assert.deepEqual(declaredThresholds(withQuirk).unitPrice, [7]);
  assert.ok(boundaryValuesFor(input("returnedUnits"), declaredThresholds(withQuirk).returnedUnits).includes(3));
});

test("a threshold the dead system would have rejected is dropped", () => {
  assert.ok(!boundaryValuesFor(input("quantity"), [99_999, "gold", null]).includes(99_999));
  assert.ok(!boundaryValuesFor(input("quantity"), [99_999, "gold", null]).includes("gold"));
});

test("every declared input gets a generator, and every record is valid for the capsule", () => {
  for (const record of fc.sample(inputsArbitrary(manifest), { numRuns: 500, seed: 42 })) {
    assert.deepEqual(Object.keys(record).sort(), manifest.inputs.map((i) => i.name).sort());
    for (const i of manifest.inputs) {
      assert.ok(isValidValue(i, record[i.name]), `${i.name}=${JSON.stringify(record[i.name])} is not a value the dead system accepted`);
    }
  }
});
