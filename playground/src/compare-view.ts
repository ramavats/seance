/**
 * Two answers to the same question, ready to put next to each other.
 *
 * The dead system and the rewrite answer in different currencies: the
 * spreadsheet gives a date as a serial number, the rewrite gives an ISO string;
 * the spreadsheet gives an error object, the rewrite might throw. The comparer
 * already knows how to reconcile those (`normaliseOutput`) and how to decide
 * whether two answers count as the same answer (`agree`, which honours each
 * output's declared tolerance). This module reuses both, so what the screen
 * calls a disagreement is exactly what the differential test calls one — never
 * a second, looser opinion written for display.
 *
 * Nothing here touches the DOM, so it can be tested in Node.
 */
import type { CapsuleOutput } from "../../src/core/capsule.js";
import { agree, normaliseOutput, type ComparedValue, type ReplacementValue } from "../../src/diff/compare.js";
import { formatOutput } from "./format.js";

/** One output, both answers, and the verdict. */
export interface AnswerRow {
  output: string;
  /** The output's cell in the dead system, so a disagreement can be looked up by hand. */
  cell: string;
  dead: string;
  rewrite: string;
  /** False when this output is a divergence. */
  agrees: boolean;
}

/**
 * Put a set of answers into the form both sides are compared in.
 *
 * Used before answers cross the worker boundary, since a `Date` or an error
 * object survives `structuredClone` but reads differently on the far side, and
 * a normalised value is a plain number, string, boolean or null.
 */
export function normaliseAnswers(
  outputs: readonly CapsuleOutput[],
  values: Record<string, ReplacementValue>,
): Record<string, ComparedValue> {
  const out: Record<string, ComparedValue> = {};
  for (const spec of outputs) out[spec.name] = normaliseOutput(spec, values[spec.name]);
  return out;
}

/**
 * A row per declared output, in the capsule's own order.
 *
 * Every output is listed, not only the ones that differ: seeing seven answers
 * agree is what makes the eighth worth looking at.
 */
export function answerRows(
  outputs: readonly CapsuleOutput[],
  dead: Record<string, ComparedValue>,
  rewrite: Record<string, ComparedValue>,
): AnswerRow[] {
  return outputs.map((spec) => {
    const deadValue = dead[spec.name] ?? null;
    const rewriteValue = rewrite[spec.name] ?? null;
    return {
      output: spec.name,
      cell: spec.cell,
      dead: formatOutput(spec, deadValue),
      rewrite: formatOutput(spec, rewriteValue),
      agrees: agree(spec, deadValue, rewriteValue),
    };
  });
}

/** How the inputs of one generated case read as a single line. */
export function describeInputs(inputs: Record<string, unknown>): string {
  return Object.entries(inputs)
    .map(([name, value]) => `${name}=${value === null || value === "" ? "(blank)" : String(value)}`)
    .join("  ");
}
