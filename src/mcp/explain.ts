/**
 * explain_divergence: not just what the dead system answered, but why
 * (Requirement 1.5).
 *
 * For each output it reports the formula in that cell and the value of every
 * cell that formula reads, so an agent whose replacement disagrees can see
 * which step of the old calculation it got wrong, rather than guessing.
 *
 * The caller may pass `expected`: the values its own implementation produced.
 * Then only the outputs that disagree are explained. With no expectations,
 * every output is explained.
 *
 * This deliberately does not run differential testing; that is `compare`. The
 * question here is about one set of inputs the caller already has in hand.
 *
 * Node-only, like the registry. Nothing here calls an LLM or the network.
 */
import type { CellInput } from "../core/capsule.js";
import type { CellExplanation, CellReference } from "../core/oracle.js";
import { askTheDead, serialiseValue, type AnswerValue } from "./ask.js";
import type { CapsuleRegistry } from "./registry.js";

/** Thrown when a caller names an output the capsule does not have. Lists the ones it does. */
export class UnknownOutputError extends Error {
  constructor(id: string, name: string, known: string[]) {
    super(`No output "${name}" on capsule "${id}". Valid outputs: ${known.join(", ")}.`);
    this.name = "UnknownOutputError";
  }
}

/** A referenced cell with its value serialised the way answers are. */
export interface ExplainedReference {
  cell: string;
  name?: string;
  role?: "input" | "output";
  formula?: string;
  value: AnswerValue;
  cells?: ExplainedReference[];
  truncated?: boolean;
}

export interface ExplainedOutput {
  output: string;
  cell: string;
  value: AnswerValue;
  /** What the caller said its own implementation produced, when it said so. */
  expected?: AnswerValue;
  /** True when `expected` was given and disagrees with the dead system. */
  differs?: boolean;
  /** null when the cell holds a literal value rather than a formula. */
  formula: string | null;
  /** The cells that formula reads, one level deep, with their values. */
  references: ExplainedReference[];
}

export interface Explanation {
  id: string;
  inputs: Record<string, AnswerValue>;
  outputs: Record<string, AnswerValue>;
  /** The outputs that differ from `expected`, or all of them when none was given. */
  explained: ExplainedOutput[];
  note: string;
}

/**
 * Explain how a capsule reached its answers for these inputs.
 *
 * Validates the capsule id and input names exactly as `ask_the_dead` does, by
 * going through it (Requirement 2.1), and rejects unknown names in `expected`
 * the same way.
 */
export function explainDivergence(
  registry: CapsuleRegistry,
  id: string,
  inputs: Record<string, CellInput> = {},
  expected?: Record<string, AnswerValue>,
): Explanation {
  // Does the id/input validation, and leaves the oracle holding these inputs.
  const answer = askTheDead(registry, id, inputs);
  const oracle = registry.oracle(id);
  const outputSpecs = oracle.manifest.outputs;

  const names = outputSpecs.map((o) => o.name);
  for (const name of Object.keys(expected ?? {})) {
    if (!names.includes(name)) throw new UnknownOutputError(id, name, names);
  }

  const narrowing = expected !== undefined && Object.keys(expected).length > 0;
  const explained: ExplainedOutput[] = [];
  for (const spec of outputSpecs) {
    const value = answer.outputs[spec.name];
    const claim = expected?.[spec.name];
    const differs = claim !== undefined && !agrees(value, claim, spec.tolerance ?? 0);
    if (narrowing && !differs) continue;
    explained.push({
      output: spec.name,
      cell: spec.cell,
      value,
      ...(claim !== undefined ? { expected: claim, differs } : {}),
      ...explainCell(oracle.explain(spec.cell), oracle.manifest),
    });
  }

  return {
    id: answer.id,
    inputs: answer.inputs,
    outputs: answer.outputs,
    explained,
    note: narrowing
      ? explained.length
        ? `${explained.length} output(s) disagree with what you expected. Each is shown with its formula and the values it read.`
        : "Every output you gave an expected value for agrees with the dead system. Nothing to explain."
      : "No expected values given, so every output is explained.",
  };
}

/** The oracle's raw explanation, with values serialised and a date-aware reading of each reference. */
function explainCell(
  explanation: CellExplanation,
  manifest: { inputs: { name: string; type: string }[]; outputs: { name: string; type?: string }[] },
): { formula: string | null; references: ExplainedReference[] } {
  const dateNames = new Set([
    ...manifest.inputs.filter((i) => i.type === "date").map((i) => i.name),
    ...manifest.outputs.filter((o) => o.type === "date").map((o) => o.name),
  ]);

  const convert = (ref: CellReference): ExplainedReference => ({
    cell: ref.cell,
    ...(ref.name !== undefined ? { name: ref.name } : {}),
    ...(ref.role !== undefined ? { role: ref.role } : {}),
    ...(ref.formula !== undefined ? { formula: ref.formula } : {}),
    // Only named date cells get ISO treatment; a bare cell's serial number could be any number.
    value: serialiseValue(ref.value, ref.name !== undefined && dateNames.has(ref.name)),
    ...(ref.cells ? { cells: ref.cells.map(convert) } : {}),
    ...(ref.truncated ? { truncated: true } : {}),
  });

  return { formula: explanation.formula, references: explanation.references.map(convert) };
}

/** Same comparison the capsule asks for: exact, or within the output's tolerance for numbers. */
function agrees(actual: AnswerValue, expected: AnswerValue, tolerance: number): boolean {
  if (typeof actual === "number" && typeof expected === "number") {
    return Math.abs(actual - expected) <= tolerance;
  }
  return actual === expected;
}
