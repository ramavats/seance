/**
 * ask_the_dead: put a question to a capsule and read the answer back in a shape
 * an agent can use (Requirement 1.3).
 *
 * Two things happen here that the oracle itself does not do:
 *
 * 1. Every input is set on every question. The registry caches oracles, and a
 *    cached oracle keeps whatever was typed into it last. Starting from the
 *    workbook's own saved inputs each time means the same question always gets
 *    the same answer, whatever was asked before it.
 * 2. Outputs are serialised: "date" outputs become ISO strings instead of Excel
 *    serial numbers, and spreadsheet errors become their codes ("#DIV/0!").
 *
 * Node-only, like the registry. Nothing here calls an LLM or the network.
 */
import type { CellInput, CellOutput } from "../core/capsule.js";
import { Oracle, serialToIso } from "../core/oracle.js";
import type { CapsuleRegistry } from "./registry.js";

/** Thrown when a caller names an input the capsule does not have. Lists the ones it does. */
export class UnknownInputError extends Error {
  constructor(id: string, name: string, known: string[]) {
    super(`No input "${name}" on capsule "${id}". Valid inputs: ${known.join(", ")}.`);
    this.name = "UnknownInputError";
  }
}

/** A serialised output value: dates as ISO strings, errors as their codes. */
export type AnswerValue = number | string | boolean | null;

export interface Answer {
  id: string;
  /** Every input as it was actually fed in, including the ones left out. */
  inputs: Record<string, AnswerValue>;
  outputs: Record<string, AnswerValue>;
}

/**
 * The inputs a capsule's workbook was saved with, captured before anything is
 * typed into its oracle. Keyed by oracle, so a rebuilt oracle (the capsule
 * changed on disk) gets a fresh baseline.
 */
const baselines = new WeakMap<Oracle, Record<string, CellInput>>();

function baselineOf(oracle: Oracle): Record<string, CellInput> {
  let saved = baselines.get(oracle);
  if (!saved) {
    saved = oracle.savedInputs();
    baselines.set(oracle, saved);
  }
  return saved;
}

/**
 * Ask a capsule what the dead system would have answered.
 *
 * Inputs you leave out keep the value the workbook was saved with. Throws
 * `UnknownCapsuleError` for an unknown id and `UnknownInputError` for an
 * unknown input name; both messages list the valid names (Requirement 2.1).
 */
export function askTheDead(
  registry: CapsuleRegistry,
  id: string,
  inputs: Record<string, CellInput> = {},
): Answer {
  const oracle = registry.oracle(id);
  const specs = oracle.manifest.inputs;
  const names = specs.map((i) => i.name);
  for (const name of Object.keys(inputs)) {
    if (!names.includes(name)) throw new UnknownInputError(id, name, names);
  }

  const asked: Record<string, CellInput> = { ...baselineOf(oracle), ...inputs };
  const answered = oracle.ask(asked);

  const echoed: Record<string, AnswerValue> = {};
  for (const spec of specs) echoed[spec.name] = serialiseValue(asked[spec.name] ?? null, spec.type === "date");

  const outputs: Record<string, AnswerValue> = {};
  for (const spec of oracle.manifest.outputs) {
    outputs[spec.name] = serialiseValue(answered[spec.name], spec.type === "date");
  }

  return { id: oracle.manifest.id, inputs: echoed, outputs };
}

/** Dates (Excel serial numbers) as ISO strings, errors as their codes, the rest unchanged. */
export function serialiseValue(value: CellOutput | undefined, isDate: boolean): AnswerValue {
  if (value === undefined) return null;
  if (value !== null && typeof value === "object") return value.error;
  if (isDate && typeof value === "number") return serialToIso(value);
  return value;
}
