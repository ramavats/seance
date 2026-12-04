/**
 * The form the playground derives from the capsule (playground/src/fields.ts).
 *
 * The form is not hand-written: it is read off the capsule's declarations, so
 * these tests check that the derivation keeps every constraint the dead system
 * had, and — the part that actually matters — that a value survives the trip
 * into a control and back out again unchanged. A round trip that quietly turns
 * a blank cell into 0, or a date into a serial number, would feed the oracle
 * inputs the user never typed.
 *
 * **Validates: Requirements 1.1**
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import type { CapsuleInput } from "../src/core/capsule.js";
import { isoToSerial, serialToIso } from "../src/core/oracle.js";
import { openCapsule } from "../src/core/load.js";
import { coerceFieldValue, humanLabel, inputLabel, toFieldValue, toFormField } from "../playground/src/fields.js";

const manifest = openCapsule("capsules/pumpkin-pricing").manifest;
const byName = (name: string): CapsuleInput => manifest.inputs.find((i) => i.name === name)!;

test("an integer input becomes a whole-number control carrying the capsule's bounds", () => {
  const field = toFormField(byName("quantity"));
  assert.equal(field.control, "number");
  assert.equal(field.step, "1");
  assert.equal(field.min, "1");
  assert.equal(field.max, "5000");
  assert.equal(field.label, "Quantity");
  assert.equal(field.description, "Pumpkins ordered");
  assert.equal(field.allowBlank, false);
});

test("a money input steps by its declared precision", () => {
  const field = toFormField(byName("unitPrice"));
  assert.equal(field.control, "number");
  // decimals: 2 is money, so the control moves a cent at a time.
  assert.equal(field.step, "0.01");
  assert.equal(field.label, "Unit price");
});

test("a text input with options becomes a select that offers blank when blank was allowed", () => {
  const field = toFormField(byName("tier"));
  assert.equal(field.control, "select");
  assert.deepEqual(field.options, ["gold", "silver"]);
  assert.equal(field.allowBlank, true, "walk-in customers had no tier; blank has to stay reachable");
});

test("a date input becomes a date control bounded by the years the system was alive", () => {
  const field = toFormField(byName("orderDate"));
  assert.equal(field.control, "date");
  assert.equal(field.min, "2019-01-01");
  assert.equal(field.max, "2024-10-31");
});

test("a text input with no options is a free-text control, and a boolean is a checkbox", () => {
  assert.equal(toFormField({ name: "note", cell: "C1", type: "text" }).control, "text");
  assert.equal(toFormField({ name: "paid", cell: "C2", type: "boolean" }).control, "checkbox");
});

test("an empty control means a blank cell, not zero", () => {
  // The dead system treated a blank cell and a 0 differently, so the form must too.
  assert.equal(coerceFieldValue(byName("returnedUnits"), ""), null);
  assert.equal(coerceFieldValue(byName("returnedUnits"), "0"), 0);
  assert.equal(coerceFieldValue(byName("tier"), ""), null);
});

test("an unparseable number is treated as blank rather than as NaN", () => {
  // A partially typed value ("-", "1e") must not reach the engine as NaN.
  assert.equal(coerceFieldValue(byName("quantity"), "-"), null);
  assert.equal(coerceFieldValue(byName("unitPrice"), "not a price"), null);
});

test("a date control's value reaches the oracle as an ISO string, which it converts itself", () => {
  const input = byName("orderDate");
  assert.equal(coerceFieldValue(input, "2024-10-31"), "2024-10-31");
  // The workbook's saved inputs arrive as Excel serials, so the control gets an ISO date.
  assert.equal(toFieldValue(input, isoToSerial("2024-10-31")), "2024-10-31");
});

test("humanLabel turns a cell's code name into a person's label", () => {
  assert.equal(humanLabel("returnedUnits"), "Returned units");
  assert.equal(humanLabel("tier"), "Tier");
  assert.equal(humanLabel("order_date"), "Order date");
});

test("inputLabel prefers the capsule's own words, and never shows a code name raw", () => {
  // The description is the best words anyone wrote for the field.
  assert.equal(inputLabel(byName("orderDate")), "Date the order was placed");
  // Cut at the first semicolon: what follows it is a note, not a label.
  assert.equal(inputLabel(byName("tier")), "Customer tier");
  // No description: spaced words, neither camelCase nor upper case.
  assert.equal(inputLabel({ name: "returnedUnits" }), "Returned units");
  assert.equal(inputLabel({ name: "orderDate" }), "Order date");
  for (const input of manifest.inputs) {
    const label = inputLabel(input);
    assert.doesNotMatch(label, /[a-z][A-Z]/, `${input.name} reads as camelCase`);
    assert.notEqual(label, label.toUpperCase(), `${input.name} reads as upper case`);
  }
});

test("every input the capsule declares produces a usable control", () => {
  for (const input of manifest.inputs) {
    const field = toFormField(input);
    assert.ok(field.label.length > 0, `${input.name} has no label`);
    assert.ok(["number", "text", "select", "date", "checkbox"].includes(field.control));
  }
});

test("property: a value survives the round trip through a control unchanged", () => {
  // Rendering a cell value into a control and reading it back must not alter it.
  // Dates are the one re-encoding: serial in, ISO out, and the oracle converts back.
  const numeric = manifest.inputs.filter((i) => i.type === "number" || i.type === "integer");
  fc.assert(
    fc.property(
      fc.constantFrom(...numeric),
      fc.integer({ min: 0, max: 400_000 }),
      (input, cents) => {
        const value = input.type === "integer" ? Math.trunc(cents / 100) : cents / 100;
        assert.equal(coerceFieldValue(input, toFieldValue(input, value)), value);
      },
    ),
    { numRuns: 200, seed: 42 },
  );

  fc.assert(
    fc.property(fc.integer({ min: 43_466, max: 45_596 }), (serial) => {
      const input = byName("orderDate");
      const shown = toFieldValue(input, serial);
      assert.match(shown, /^\d{4}-\d{2}-\d{2}$/);
      assert.equal(isoToSerial(String(coerceFieldValue(input, shown))), serial);
    }),
    { numRuns: 200, seed: 42 },
  );

  fc.assert(
    fc.property(fc.constantFrom("gold", "silver"), (tier) => {
      const input = byName("tier");
      assert.equal(coerceFieldValue(input, toFieldValue(input, tier)), tier);
    }),
    { numRuns: 20, seed: 42 },
  );

  // Blank round-trips as blank for every input, whatever its type.
  for (const input of manifest.inputs) {
    assert.equal(coerceFieldValue(input, toFieldValue(input, null)), null, `${input.name} lost its blank`);
  }
});

test("the date bounds used above really are the capsule's lifetime", () => {
  // Guards the generator in the property: if the capsule's dates move, this fails
  // rather than the property silently testing the wrong range.
  assert.equal(serialToIso(43_466), "2019-01-01");
  assert.equal(serialToIso(45_596), "2024-10-31");
});
