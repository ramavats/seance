/**
 * The naive rewrite, as something that can be put on the stand, and the two
 * unit tests its author was satisfied by.
 *
 * These cases are the whole reason the demo lands: they are the examples a
 * careful developer would pick by hand, and the rewrite passes both
 * (Requirement 2.1 of the playground spec). They are kept here, apart from the
 * CLI spike, so the terminal run and the browser run show the same two tests
 * passing rather than two hand-written copies that could drift apart.
 *
 * Browser-safe: no `node:` imports, so the playground can import it directly.
 */
import type { CellInput } from "../src/core/capsule.js";
import { diffInputs, type DeadSystem, type Implementation, type OutputDiff } from "../src/diff/compare.js";
import { priceOrder, type Order } from "./naive-impl.js";

/** The naive rewrite, in the shape the comparer asks questions in. */
export const naive: Implementation = (inputs) => priceOrder(inputs as unknown as Order);

export interface UnitCase {
  /** What the test would be called in a test file. */
  name: string;
  inputs: Record<string, CellInput>;
}

/**
 * The two hand-picked examples. One ordinary silver order, one small gold order
 * with returns: between them they touch every output, which is exactly why
 * their author stopped looking. Neither lands on a rounding half, so neither
 * catches the lie the séance finds.
 */
export const HAND_PICKED_CASES: readonly UnitCase[] = [
  {
    name: "a silver order, nothing returned",
    inputs: { quantity: 120, unitPrice: 4.25, tier: "silver", orderDate: "2019-10-31", returnedUnits: 0 },
  },
  {
    name: "a small gold order with two returns",
    inputs: { quantity: 10, unitPrice: 2, tier: "gold", orderDate: "2021-06-15", returnedUnits: 2 },
  },
];

export interface UnitCaseResult extends UnitCase {
  passed: boolean;
  /** Empty when it passed. Present so a failure can be read, not just counted. */
  diffs: OutputDiff[];
}

/**
 * Run the hand-picked cases against the dead system.
 *
 * A "unit test" here is still a differential test: the expected values are the
 * dead system's own answers, not numbers somebody typed into an assertion. That
 * is the only thing keeping the two examples honest.
 */
export function runHandPickedCases(dead: DeadSystem, impl: Implementation = naive): UnitCaseResult[] {
  return HAND_PICKED_CASES.map((unitCase) => {
    const { diffs } = diffInputs(dead, impl, unitCase.inputs);
    return { ...unitCase, passed: diffs.length === 0, diffs };
  });
}
