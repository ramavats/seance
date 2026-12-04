/**
 * The divergence, said in two numbers.
 *
 * The side-by-side table is the evidence, but it is a table: eight rows, one of
 * which matters. The reveal is the sentence a person repeats afterwards — "the
 * spreadsheet says −41, the rewrite says −40" — so it is built before the table
 * and set large.
 *
 * Everything here is derived from the run's own figures. In particular the
 * explanation is only offered when the two answers actually are a rounding tie
 * broken in opposite directions, which is checkable: two integers one apart,
 * with the dead system's answer the one further from zero, means the midpoint
 * between them is a half that Excel rounded away from zero and JavaScript
 * rounded towards positive infinity. Any other shape of disagreement gets no
 * explanation rather than a guessed one.
 *
 * Nothing here touches the DOM, so it can be tested in Node.
 */
import type { CapsuleOutput } from "../../src/core/capsule.js";
import type { OutputDiff } from "../../src/diff/compare.js";
import { formatNumber, formatOutput } from "./format.js";

/** The real minus sign (U+2212). A hyphen reads as a dash at 4rem. */
const MINUS = "\u2212";

/** One disagreement, ready to be set large. */
export interface Reveal {
  /** The output the two systems answered differently. */
  output: string;
  /** What the dead system answered, as display text. */
  dead: string;
  /** What the rewrite answered, as display text. */
  rewrite: string;
  /** Why they differ, when the figures themselves show why. */
  why?: string;
}

/**
 * The disagreement to put at the top, or null when there is nothing to reveal.
 *
 * The first numeric disagreement wins, because a number is what the reveal is
 * for; failing that, the first disagreement of any kind.
 */
export function revealFor(outputs: readonly CapsuleOutput[], diffs: readonly OutputDiff[]): Reveal | null {
  if (diffs.length === 0) return null;
  const numeric = diffs.find((diff) => typeof diff.dead === "number" && typeof diff.replacement === "number");
  const diff = numeric ?? diffs[0];
  const spec = outputs.find((output) => output.name === diff.output) ?? { name: diff.output, cell: diff.cell };
  const reveal: Reveal = {
    output: diff.output,
    dead: figure(formatOutput(spec, diff.dead)),
    rewrite: figure(formatOutput(spec, diff.replacement)),
  };
  const why = roundingNote(diff.dead, diff.replacement);
  return why ? { ...reveal, why } : reveal;
}

/**
 * The rounding tie these two answers came from, if that is what they are.
 *
 * `ROUND(-40.5, 0)` is -41 in Excel, which breaks ties away from zero, and -40
 * in JavaScript, where `Math.round` breaks them towards positive infinity. The
 * tie itself is recoverable from the answers: it is the midpoint.
 */
function roundingNote(dead: unknown, rewrite: unknown): string | undefined {
  if (typeof dead !== "number" || typeof rewrite !== "number") return undefined;
  if (!Number.isInteger(dead) || !Number.isInteger(rewrite)) return undefined;
  if (Math.abs(dead - rewrite) !== 1) return undefined;
  // Away from zero means the spreadsheet's answer is the larger magnitude.
  if (Math.abs(dead) <= Math.abs(rewrite)) return undefined;
  const tie = (dead + rewrite) / 2;
  return `Excel rounds ${figure(formatNumber(tie))} away from zero. JavaScript doesn't.`;
}

/** A figure as it is set on screen: a real minus sign, not a hyphen. */
export function figure(text: string): string {
  return text.startsWith("-") ? MINUS + text.slice(1) : text;
}
