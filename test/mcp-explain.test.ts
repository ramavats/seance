import { test } from "node:test";
import assert from "node:assert/strict";
import { CapsuleRegistry, UnknownCapsuleError } from "../src/mcp/registry.js";
import { UnknownInputError } from "../src/mcp/ask.js";
import { explainDivergence, UnknownOutputError } from "../src/mcp/explain.js";

const registry = new CapsuleRegistry("capsules");
const base = { quantity: 120, unitPrice: 4.25, tier: "silver", orderDate: "2019-10-31", returnedUnits: 3 };

/** Requirement 1.5: the cell's formula, and the values of the cells it reads. */
test("explain_divergence resolves a formula's references to their values", () => {
  const explanation = explainDivergence(registry, "pumpkin-pricing", base);
  const discount = explanation.explained.find((e) => e.output === "discountAmount")!;

  assert.equal(discount.cell, "B12");
  assert.equal(discount.formula, "=ROUND(B9*(B10+B11),2)");
  assert.equal(discount.value, 25.5);

  // B9, B10 and B11 are themselves formulas, each reported with the value it held.
  const byCell = new Map(discount.references.map((r) => [r.cell, r]));
  assert.deepEqual([...byCell.keys()].sort(), ["B10", "B11", "B9"]);
  assert.equal(byCell.get("B9")!.value, 510);
  assert.equal(byCell.get("B9")!.formula, "=ROUND(B2*B3,2)");
  assert.equal(byCell.get("B10")!.value, 0.05);
  assert.equal(byCell.get("B11")!.value, 0);
  // Named cells are labelled, so the agent can line them up with its own code.
  assert.equal(byCell.get("B9")!.name, "subtotal");
  assert.equal(byCell.get("B9")!.role, "output");
});

/** Input cells are references too: literal values, named, with no formula of their own. */
test("explain_divergence names input cells and shows the value fed into them", () => {
  const explanation = explainDivergence(registry, "pumpkin-pricing", { ...base, quantity: 1, unitPrice: 7 });
  const subtotal = explanation.explained.find((e) => e.output === "subtotal")!;

  const quantity = subtotal.references.find((r) => r.name === "quantity")!;
  assert.equal(quantity.cell, "B2");
  assert.equal(quantity.role, "input");
  assert.equal(quantity.value, 1);
  assert.equal(quantity.formula, undefined);
  assert.equal(subtotal.references.find((r) => r.name === "unitPrice")!.value, 7);
});

/** A date reference reads as an ISO string, not an Excel serial number. */
test("explain_divergence renders a referenced date cell as an ISO string", () => {
  const explanation = explainDivergence(registry, "pumpkin-pricing", base);
  const due = explanation.explained.find((e) => e.output === "paymentDue")!;

  assert.equal(due.formula, "=EOMONTH(B5,1)");
  assert.equal(due.value, "2019-11-30");
  assert.equal(due.references.find((r) => r.name === "orderDate")!.value, "2019-10-31");
});

/** Requirement 1.5: with expectations, only the outputs that differ get explained. */
test("explain_divergence narrows to the outputs that differ from the caller's expectations", () => {
  const explanation = explainDivergence(
    registry,
    "pumpkin-pricing",
    { ...base, quantity: 1, unitPrice: 7 },
    // ROUND(-10.5, 0) is -11 in Excel; a JavaScript Math.round rewrite says -10.
    { subtotal: 7, damageCredit: -10 },
  );

  assert.deepEqual(
    explanation.explained.map((e) => e.output),
    ["damageCredit"],
  );
  const credit = explanation.explained[0];
  assert.equal(credit.value, -11);
  assert.equal(credit.expected, -10);
  assert.equal(credit.differs, true);
  assert.equal(credit.formula, "=ROUND(-B6*B3*0.5,0)");
  assert.equal(credit.references.find((r) => r.name === "returnedUnits")!.value, 3);
});

test("explain_divergence explains every output when no expectations are given", () => {
  const explanation = explainDivergence(registry, "pumpkin-pricing", base);
  assert.equal(explanation.explained.length, 8);
  assert.ok(explanation.explained.every((e) => e.expected === undefined && e.differs === undefined));
  assert.match(explanation.note, /every output/i);
});

test("explain_divergence says so when the caller's expectations all agree", () => {
  const explanation = explainDivergence(registry, "pumpkin-pricing", base, { subtotal: 510, orderTotal: 478.5 });
  assert.deepEqual(explanation.explained, []);
  assert.match(explanation.note, /agree/i);
});

/** Requirement 2.1: the same validation as ask_the_dead, plus output names. */
test("explain_divergence rejects unknown ids, inputs and outputs, listing the valid names", () => {
  assert.throws(() => explainDivergence(registry, "nope", {}), UnknownCapsuleError);
  assert.throws(() => explainDivergence(registry, "pumpkin-pricing", { quantitiy: 1 }), UnknownInputError);
  assert.throws(
    () => explainDivergence(registry, "pumpkin-pricing", base, { total: 1 }),
    (err: unknown) => {
      assert.ok(err instanceof UnknownOutputError);
      assert.match(err.message, /total/);
      assert.match(err.message, /subtotal, tierDiscountRate/);
      return true;
    },
  );
});
