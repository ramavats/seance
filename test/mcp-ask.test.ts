import { test } from "node:test";
import assert from "node:assert/strict";
import { CapsuleRegistry, UnknownCapsuleError } from "../src/mcp/registry.js";
import { askTheDead, UnknownInputError } from "../src/mcp/ask.js";

const registry = new CapsuleRegistry("capsules");

/** Requirement 1.3: the oracle's outputs, dates as ISO strings. */
test("ask_the_dead answers with dates as ISO strings, not serial numbers", () => {
  const answer = askTheDead(registry, "pumpkin-pricing", {
    quantity: 120,
    unitPrice: 4.25,
    tier: "silver",
    orderDate: "2019-10-31",
    returnedUnits: 3,
  });

  assert.equal(answer.outputs.subtotal, 510);
  assert.equal(answer.outputs.tierDiscountRate, 0.05);
  // EOMONTH(2019-10-31, 1): the end of the following month, as a date not a number.
  assert.equal(answer.outputs.paymentDue, "2019-11-30");
  // 510 - 25.50 discount - 6 damage credit = 478.50, just under the 500 shipping threshold.
  assert.equal(answer.outputs.orderTotal, 478.5);
  assert.equal(answer.outputs.freeShipping, false);
  // The question is echoed back in the same shape it was asked.
  assert.equal(answer.inputs.orderDate, "2019-10-31");
  assert.equal(answer.inputs.quantity, 120);
});

/** Requirement 1.3: spreadsheet errors come back as their codes. */
test("ask_the_dead reports a spreadsheet error as its code", () => {
  const answer = askTheDead(registry, "pumpkin-pricing", { unitPrice: "banana" });
  assert.equal(answer.outputs.subtotal, "#VALUE!");
  assert.equal(typeof answer.outputs.subtotal, "string");
});

/** The registry caches oracles, so the same question must not drift between asks. */
test("inputs left out fall back to the workbook's saved values, every time", () => {
  const baseline = askTheDead(registry, "pumpkin-pricing", {});
  askTheDead(registry, "pumpkin-pricing", { quantity: 2000, tier: "gold", unitPrice: 30 });
  assert.deepEqual(askTheDead(registry, "pumpkin-pricing", {}), baseline);
  assert.equal(baseline.outputs.volumeDiscountRate, 0);
});

/** Requirement 2.1: an unknown input name lists the valid ones. */
test("an unknown input name errors and lists the capsule's inputs", () => {
  assert.throws(
    () => askTheDead(registry, "pumpkin-pricing", { quantitiy: 5 }),
    (err: unknown) => {
      assert.ok(err instanceof UnknownInputError);
      assert.match(err.message, /quantitiy/);
      assert.match(err.message, /quantity, unitPrice, tier, orderDate, returnedUnits/);
      return true;
    },
  );
});

/** Requirement 2.1: an unknown capsule id lists the valid ones. */
test("an unknown capsule id errors and lists the known capsules", () => {
  assert.throws(
    () => askTheDead(registry, "the-dear-departed", { quantity: 5 }),
    (err: unknown) => {
      assert.ok(err instanceof UnknownCapsuleError);
      assert.match(err.message, /pumpkin-pricing/);
      return true;
    },
  );
});
