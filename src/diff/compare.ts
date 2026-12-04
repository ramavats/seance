/**
 * Differential comparison: run a replacement and the dead system on the same
 * generated inputs and report where they disagree (Requirement 2.1).
 *
 * Everything here is deterministic. The inputs come from the capsule's own
 * declarations (see arbitraries.ts), the seed is fixed and reported, and a
 * failure is shrunk to the smallest input that still diverges, so a divergence
 * can be reproduced exactly by anyone who has the capsule (Requirements 2.3,
 * 2.5). No LLM, no network.
 *
 * Comparison rules (Requirement 2.2):
 *   - numbers agree within the output's declared `tolerance`, default 0 (exact);
 *   - "date" outputs are compared as ISO strings, so a replacement may answer
 *     with an Excel serial number, an ISO string or a Date and still agree;
 *   - spreadsheet errors are compared as their codes ("#DIV/0!");
 *   - everything else is compared with strict equality.
 */
import fc from "fast-check";
import type { CapsuleManifest, CapsuleOutput, CellInput, CellOutput } from "../core/capsule.js";
import { serialToIso } from "../core/oracle.js";
import { inputsArbitrary } from "./arbitraries.js";

/**
 * The demo seed. Fixed by default so that two people running the same
 * comparison against the same capsule see the same counterexample.
 */
export const DEFAULT_SEED = 42;
/** Enough runs to reach the boundaries the generators bias toward. */
export const DEFAULT_NUM_RUNS = 2000;

/**
 * The dead system, as the comparer needs it: a manifest and the ability to
 * answer. `Oracle` satisfies this; so does anything else that can testify.
 */
export interface DeadSystem {
  manifest: CapsuleManifest;
  ask(inputs: Record<string, CellInput>): Record<string, CellOutput>;
}

/** What a replacement may answer with. `Date` and serial numbers are both accepted for dates. */
export type ReplacementValue = CellOutput | Date | undefined;

/** The replacement under test: the same question, its own answer. */
export type Implementation = (inputs: Record<string, CellInput>) => Record<string, ReplacementValue>;

/** A value after normalisation, in the form both sides are compared in. */
export type ComparedValue = number | string | boolean | null;

/** One output where the two sides disagreed. */
export interface OutputDiff {
  /** The capsule's name for the output. */
  output: string;
  /** Its cell in the dead system, so the disagreement can be looked up by hand. */
  cell: string;
  /** What the dead system answered. */
  dead: ComparedValue;
  /** What the replacement answered. */
  replacement: ComparedValue;
  /** The tolerance applied, when the output declared one. */
  tolerance?: number;
}

/**
 * What a comparison run reports as it happens.
 *
 * A run has two phases, and the difference matters to anyone watching: first it
 * asks fresh inputs until one of them diverges, then it shrinks that input
 * towards the smallest one that still diverges. Each `shrink` carries a smaller
 * counterexample than the last, so the final one is the minimal input.
 *
 * Only inputs that still diverge are reported during shrinking; the candidates
 * that turned out to agree are how shrinking works, not something to show.
 */
export type CompareEvent =
  | { phase: "run"; runs: number; inputs: Record<string, CellInput> }
  | { phase: "diverged"; runs: number; inputs: Record<string, CellInput>; diffs: OutputDiff[] }
  | { phase: "shrink"; shrinks: number; inputs: Record<string, CellInput>; diffs: OutputDiff[] };

export interface CompareOptions {
  numRuns?: number;
  seed?: number;
  /**
   * Called as the run proceeds, for a progress display. Synchronous and on the
   * hot path: a caller that wants to show every run should throttle, not block.
   * Leaving it out changes nothing about the run, so a reported comparison and
   * a silent one give the same answer.
   */
  onEvent?: (event: CompareEvent) => void;
  /**
   * Inputs to leave out of the comparison, because a quirk ruled `fix` says the
   * replacement is allowed to differ there (Requirement 2.4). The ledger builds
   * this predicate; `excluded` in the result counts the distinct inputs it
   * skipped.
   */
  exclude?: (inputs: Record<string, CellInput>) => boolean;
}

export interface CompareResult {
  /** True when no generated input made the two sides disagree. */
  ok: boolean;
  /** How many inputs were tried. */
  runs: number;
  /** The seed used, always reported so the run can be repeated (Requirement 2.5). */
  seed: number;
  /** The shrunk minimal input that diverges, when one was found (Requirement 2.3). */
  counterexample?: Record<string, CellInput>;
  /** How many times the counterexample was shrunk on the way to being minimal. */
  shrinks?: number;
  /** Every output that differs for the counterexample. Empty when `ok`. */
  diffs: OutputDiff[];
  /** Set when the replacement threw instead of answering: the error's message. */
  threw?: string;
  /** How many distinct generated inputs were excluded by a `fix` ruling. */
  excluded: number;
}

/**
 * Compare a replacement with the dead system across generated inputs.
 *
 * Returns rather than throws: a divergence is a result, not an accident. The
 * caller decides what to do with it (print it, exit 1, offer it to the ledger).
 */
export function compare(dead: DeadSystem, impl: Implementation, options: CompareOptions = {}): CompareResult {
  const numRuns = options.numRuns ?? DEFAULT_NUM_RUNS;
  const seed = options.seed ?? DEFAULT_SEED;
  const exclude = options.exclude;
  const onEvent = options.onEvent;

  // Shrinking re-runs the property on inputs it has already seen, so excluded
  // inputs are counted by identity rather than by call.
  const excluded = new Set<string>();

  // Progress bookkeeping, for `onEvent` only. The reported totals still come
  // from fast-check's own count, so a silent run and a watched one agree.
  let runs = 0;
  let shrinks = 0;
  let diverged = false;

  const property = fc.property(inputsArbitrary(dead.manifest), (inputs) => {
    if (exclude?.(inputs)) {
      excluded.add(JSON.stringify(inputs));
      fc.pre(false);
    }
    const { diffs } = diffInputs(dead, impl, inputs);
    const agreed = diffs.length === 0;
    if (onEvent) {
      if (!diverged) {
        runs += 1;
        if (agreed) onEvent({ phase: "run", runs, inputs });
        else {
          diverged = true;
          onEvent({ phase: "diverged", runs, inputs, diffs });
        }
      } else if (!agreed) {
        shrinks += 1;
        onEvent({ phase: "shrink", shrinks, inputs, diffs });
      }
    }
    return agreed;
  });

  const run = fc.check(property, { numRuns, seed });

  if (!run.failed || !run.counterexample) {
    return { ok: true, runs: run.numRuns, seed, diffs: [], excluded: excluded.size };
  }

  const [inputs] = run.counterexample;
  const { diffs, threw } = diffInputs(dead, impl, inputs);
  return {
    ok: false,
    runs: run.numRuns,
    seed,
    counterexample: inputs,
    shrinks: run.numShrinks,
    diffs,
    threw,
    excluded: excluded.size,
  };
}

/**
 * One input, both sides, every declared output compared. The unit the property
 * is built from, and the way to re-examine a counterexample afterwards.
 *
 * A replacement that throws counts as disagreeing on every output it owed an
 * answer for: a crash is a divergence, not a reason to stop the run.
 */
export function diffInputs(
  dead: DeadSystem,
  impl: Implementation,
  inputs: Record<string, CellInput>,
): { diffs: OutputDiff[]; threw?: string } {
  let mine: Record<string, ReplacementValue> = {};
  let threw: string | undefined;
  try {
    mine = impl(inputs);
  } catch (e) {
    threw = e instanceof Error ? e.message : String(e);
  }
  const theirs = dead.ask(inputs);

  const diffs: OutputDiff[] = [];
  for (const spec of dead.manifest.outputs) {
    const deadValue = normaliseOutput(spec, theirs[spec.name]);
    const replacementValue = threw === undefined ? normaliseOutput(spec, mine[spec.name]) : null;
    if (threw === undefined && agree(spec, deadValue, replacementValue)) continue;
    diffs.push({
      output: spec.name,
      cell: spec.cell,
      dead: deadValue,
      replacement: replacementValue,
      tolerance: spec.tolerance,
    });
  }
  return { diffs, threw };
}

/** Both sides in one shape: dates as ISO strings, errors as their codes, missing as blank. */
export function normaliseOutput(spec: CapsuleOutput, value: ReplacementValue): ComparedValue {
  if (value === undefined) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (value !== null && typeof value === "object") return value.error;
  if (spec.type === "date" && typeof value === "number") return serialToIso(value);
  return value;
}

/** Do these two answers count as the same answer for this output? */
export function agree(spec: CapsuleOutput, dead: ComparedValue, replacement: ComparedValue): boolean {
  if (typeof dead === "number" && typeof replacement === "number") {
    return Math.abs(dead - replacement) <= (spec.tolerance ?? 0);
  }
  return dead === replacement;
}
