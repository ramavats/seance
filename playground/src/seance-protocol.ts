/**
 * What the page and the séance worker say to each other.
 *
 * The comparison is a tight synchronous loop around a formula engine: a few
 * thousand workbook evaluations. On the main thread that freezes the tab, so it
 * runs in a Web Worker and reports back as it goes. Only plain data crosses the
 * boundary (`structuredClone`), which is why answers are normalised to numbers,
 * strings, booleans and null before they are posted.
 *
 * Shared by both sides so neither can invent a message the other does not know.
 */
import type { CellInput } from "../../src/core/capsule.js";
import type { ComparedValue, OutputDiff } from "../../src/diff/compare.js";

/** Start a run. The page sends exactly one of these per séance. */
export interface StartSeance {
  type: "start";
  capsuleId: string;
  /** The page's base URL: the worker's own location is the bundled script, not the page. */
  base: string;
  /** Fixed at 42 for the demo, and reported back so the run can be repeated. */
  seed: number;
  numRuns: number;
}

/** Still asking fresh inputs, none of which has diverged yet. */
export interface AskingProgress {
  type: "asking";
  runs: number;
  inputs: Record<string, CellInput>;
}

/** An input diverged. From here on the run is shrinking it. */
export interface DivergedNotice {
  type: "diverged";
  /** Which input it was: "the 14th input" is the whole point of the demo. */
  runs: number;
  inputs: Record<string, CellInput>;
  diffs: OutputDiff[];
}

/** A smaller input that still diverges. Each one is smaller than the last. */
export interface ShrinkStep {
  type: "shrink";
  shrinks: number;
  inputs: Record<string, CellInput>;
  diffs: OutputDiff[];
}

/** The minimal counterexample, with both sides' full answers for it. */
export interface SeanceVerdict {
  type: "verdict";
  ok: boolean;
  runs: number;
  seed: number;
  shrinks: number;
  counterexample?: Record<string, CellInput>;
  /** Every declared output, as the dead system answered it for the counterexample. */
  dead?: Record<string, ComparedValue>;
  /** The same outputs, as the rewrite answered them. */
  rewrite?: Record<string, ComparedValue>;
  diffs: OutputDiff[];
  /** Set when the rewrite threw instead of answering. */
  threw?: string;
}

/** The worker could not even start: a missing capsule, a broken workbook. */
export interface SeanceFailure {
  type: "failure";
  message: string;
}

export type SeanceMessage = AskingProgress | DivergedNotice | ShrinkStep | SeanceVerdict | SeanceFailure;

/**
 * How often an `asking` message is posted while the run is still looking.
 *
 * Posting every run would send thousands of messages for a correct rewrite and
 * turn the counter into a blur. Every 25th keeps the number visibly moving, and
 * the exact run that diverges is reported separately, so nothing is lost by
 * sampling.
 */
export const PROGRESS_EVERY = 25;

/** Should this run number be reported? Keeps page and worker agreeing on the sampling. */
export function shouldReport(runs: number): boolean {
  return runs === 1 || runs % PROGRESS_EVERY === 0;
}
