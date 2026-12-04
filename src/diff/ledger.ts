/**
 * The quirks ledger, as differential testing uses it.
 *
 * A quirk is a known way the dead system behaves surprisingly, plus a ruling on
 * what a replacement must do about it. This module is the only place that turns
 * those rulings into consequences for a comparison run:
 *
 *   reproduce  – nothing to do. The replacement must match the dead system, so
 *                the comparison stays in force for those inputs.
 *   fix        – the replacement is allowed to differ there, so inputs matching
 *                the quirk's example are excluded from the run and counted
 *                (Requirement 2.4).
 *   undecided  – also nothing to do: an undecided quirk never excuses a
 *                divergence. It stays visible until a person rules on it.
 *
 * When a divergence matches no quirk on the ledger, this module composes the
 * quirk that *would* record it, ruled `undecided`, and hands it back as an
 * offer (Requirement 3.1). It is an offer, not a write: the caller (the CLI, an
 * agent) decides whether to append it, and the only thing that can be appended
 * is an open question. No code here, and nothing it calls, can write or change a
 * ruling (Requirement 3.2) — `appendUndecidedQuirk` goes through the capsule's
 * append-only writer and then re-reads the ledger to prove the existing quirks
 * and their rulings came back untouched.
 *
 * Matching is by example and by output name, which is all a quirk records: the
 * generated inputs must agree with every input the quirk's example names, and
 * the diverging outputs must be ones the quirk is about (see `quirkOutputs`).
 *
 * The rules here are pure and browser-safe. `appendUndecidedQuirk` is Node-only
 * and reaches its filesystem dependency through a dynamic import the bundler is
 * told to leave alone, so importing this module never drags the filesystem in —
 * neither at runtime nor into the playground's bundle.
 */
import type { CapsuleManifest, CellInput, Quirk } from "../core/capsule.js";
import type { CompareResult, OutputDiff } from "./compare.js";
import type { CapsuleRegistry } from "../mcp/registry.js";

/** Every quirk on a manifest's ledger, tolerating a manifest that has none. */
export function quirksOf(manifest: CapsuleManifest): Quirk[] {
  return Array.isArray(manifest.quirks) ? manifest.quirks : [];
}

/** The ids of quirks nobody has ruled on. Never empty silently: callers print this. */
export function undecidedQuirks(manifest: CapsuleManifest): Quirk[] {
  return quirksOf(manifest).filter((q) => q.ruling === "undecided");
}

/**
 * The outputs a quirk is about.
 *
 * A quirk records no output field, so its subject is read from its summary: the
 * capsule's own name for an output, or that output's cell, appearing as a whole
 * word. "ROUND(-10.5) makes orderTotal -11" is about orderTotal and nothing
 * else. A summary that names no output at all is about the whole system, and
 * `[]` is returned to mean exactly that: it matches any diverging output.
 */
export function quirkOutputs(manifest: CapsuleManifest, quirk: Quirk): string[] {
  const haystack = quirk.summary ?? "";
  const named: string[] = [];
  for (const output of manifest.outputs) {
    if (mentions(haystack, output.name) || mentions(haystack, output.cell)) named.push(output.name);
  }
  return named;
}

/** Does `text` contain `token` as a whole word, ignoring case? */
function mentions(text: string, token: string): boolean {
  if (!token) return false;
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9])${escaped}($|[^A-Za-z0-9])`, "i").test(text);
}

/**
 * Does this generated input fall under the quirk's example?
 *
 * The example is a partial input: it names only the values that bring the quirk
 * out, so every input it names must agree and the rest are free. A quirk with
 * no example states no condition, and matches nothing — see
 * `Exclusion.withoutExample`, which reports those rather than letting a vague
 * quirk quietly excuse everything.
 */
export function inputsMatchQuirk(quirk: Quirk, inputs: Record<string, CellInput>): boolean {
  const example = quirk.example;
  if (!example || Object.keys(example).length === 0) return false;
  return Object.entries(example).every(([name, value]) => sameValue(inputs[name], value));
}

/** Input values as the ledger compares them: a blank cell and an empty string are one value. */
export function sameValue(a: CellInput | undefined, b: CellInput | undefined): boolean {
  const norm = (v: CellInput | undefined) => (v === undefined || v === "" ? null : v);
  return norm(a) === norm(b);
}

/**
 * The quirk that already accounts for this divergence, if any: its example
 * covers the inputs and it is about at least one of the diverging outputs.
 *
 * Rulings are ignored on purpose. "Which quirk is this?" is a different
 * question from "what does its ruling allow?", and conflating them is how an
 * undecided quirk ends up silently passing.
 */
export function findQuirkFor(
  manifest: CapsuleManifest,
  inputs: Record<string, CellInput>,
  diffs: readonly OutputDiff[],
  quirks: readonly Quirk[] = quirksOf(manifest),
): Quirk | undefined {
  const diverging = diffs.map((d) => d.output);
  return quirks.find((quirk) => {
    if (!inputsMatchQuirk(quirk, inputs)) return false;
    const subjects = quirkOutputs(manifest, quirk);
    // A quirk that names no output is about the system as a whole.
    return subjects.length === 0 || diverging.length === 0 || subjects.some((name) => diverging.includes(name));
  });
}

/** The predicate `compare` needs, plus what it was built from, so a run can say so. */
export interface Exclusion {
  /** Inputs a `fix` ruling excuses the replacement from (Requirement 2.4). */
  exclude: (inputs: Record<string, CellInput>) => boolean;
  /** The `fix` quirks driving the exclusion. */
  quirks: Quirk[];
  /**
   * Quirks ruled `fix` that give no example. They exclude nothing — a ruling
   * without a condition cannot be applied — and are reported so the run can say
   * the ledger needs an example rather than appearing to honour the ruling.
   */
  withoutExample: Quirk[];
}

/**
 * Turn the `fix` rulings on a ledger into the exclusion a comparison applies.
 *
 * Only `fix` excludes anything. `reproduce` and `undecided` leave the
 * comparison exactly as strict as it was.
 */
export function exclusionFor(manifest: CapsuleManifest): Exclusion {
  const fixes = quirksOf(manifest).filter((q) => q.ruling === "fix");
  const withExample = fixes.filter((q) => q.example && Object.keys(q.example).length > 0);
  const withoutExample = fixes.filter((q) => !withExample.includes(q));
  return {
    exclude: (inputs) => withExample.some((quirk) => inputsMatchQuirk(quirk, inputs)),
    quirks: withExample,
    withoutExample,
  };
}

/** What `offerQuirk` found: either an open question to append, or a quirk that already covers it. */
export interface QuirkOffer {
  /**
   * The quirk to append, ruled `undecided`, when this divergence is new.
   * Null when the ledger already records it.
   */
  quirk: Quirk | null;
  /** The quirk that already covers this divergence, when there is one. */
  existing?: Quirk;
  /** Said plainly, for a prompt or a report. */
  note: string;
}

/**
 * Offer the quirk a divergence deserves (Requirement 3.1).
 *
 * Composed, never written. The summary names each diverging output with both
 * answers; the example is the shrunk counterexample in full, so re-running it
 * reproduces the divergence exactly. The ruling is `undecided`, because this
 * code is not entitled to decide whether the dead system was right.
 *
 * Returns null for a result that agreed: there is nothing to record.
 */
export function offerQuirk(manifest: CapsuleManifest, result: CompareResult): QuirkOffer | null {
  if (result.ok || !result.counterexample) return null;
  const inputs = result.counterexample;

  const existing = findQuirkFor(manifest, inputs, result.diffs);
  if (existing) {
    return {
      quirk: null,
      existing,
      note: existing.ruling === "undecided"
        ? `This divergence is already on the ledger as "${existing.id}", still undecided. It does not excuse the replacement: a person has to rule on it.`
        : `This divergence is already on the ledger as "${existing.id}", ruled ${existing.ruling}${existing.ruledBy ? ` by ${existing.ruledBy}` : ""}.`,
    };
  }

  return {
    quirk: {
      // Empty: the id is minted by the capsule's writer when the quirk is
      // appended, so it is unique in that ledger. An offer has no id yet.
      id: "",
      summary: summarise(result),
      example: { ...inputs },
      // The only ruling this code may write. A person changes it, by hand.
      ruling: "undecided",
    },
    note: "Nothing on the ledger covers this divergence. Appending it records an open question, ruled undecided, for a person to settle: does the replacement reproduce the dead system here, or fix it?",
  };
}

/** One sentence naming what disagreed and what each side said. */
export function summarise(result: CompareResult): string {
  if (result.threw !== undefined) {
    return `The replacement threw instead of answering: ${result.threw}`;
  }
  const parts = result.diffs.map((d) => `${d.output} is ${render(d.dead)} in the dead system but ${render(d.replacement)} in the replacement`);
  if (parts.length === 0) return "The replacement disagreed with the dead system.";
  return parts.join("; ");
}

function render(value: unknown): string {
  if (value === null) return "blank";
  return typeof value === "string" ? `"${value}"` : String(value);
}

/** The result of appending an offered quirk. */
export interface AppendedQuirk {
  /** The quirk as written, ruling included (always `undecided`). */
  quirk: Quirk;
  /** Every quirk still awaiting a ruling, this one among them. */
  undecidedQuirks: string[];
  /** The capsule.json that was written. */
  manifest: string;
}

/** Thrown when an append would have altered anything already on the ledger. */
export class LedgerTamperError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LedgerTamperError";
  }
}

/**
 * Append an offered quirk to a capsule's ledger as an open question.
 *
 * Node-only. The write itself is the capsule's own append-only writer, which
 * has no ruling parameter and lands the file atomically; afterwards the ledger
 * is read back and every quirk that was there before is compared with what it
 * was, so a changed ruling is an error rather than a surprise (Requirement
 * 3.2).
 */
export async function appendUndecidedQuirk(
  registry: CapsuleRegistry,
  capsuleId: string,
  offer: QuirkOffer,
): Promise<AppendedQuirk> {
  if (!offer.quirk) {
    throw new LedgerTamperError(
      `This divergence is already recorded as "${offer.existing?.id}". An existing quirk is never rewritten; rule on it instead.`,
    );
  }

  const before = quirksOf(registry.locate(capsuleId).manifest);
  // Resolved at runtime, deliberately out of a bundler's sight: `record.ts`
  // imports the filesystem, and the playground imports this module for
  // `offerQuirk`. Without the hint, bundling the browser build follows this
  // import and ships a stubbed `node:fs` into the page.
  const { recordQuirk } = await import(/* @vite-ignore */ "../mcp/record.js");
  const recorded = recordQuirk(registry, capsuleId, offer.quirk.summary, offer.quirk.example);

  const after = quirksOf(registry.locate(capsuleId).manifest);
  assertRulingsPreserved(before, after);

  return {
    quirk: recorded.quirk,
    undecidedQuirks: recorded.undecidedQuirks,
    manifest: recorded.manifest,
  };
}

/**
 * Prove an append was an append: the ledger still starts with the quirks it had,
 * each one identical, field for field (Requirement 3.2).
 */
export function assertRulingsPreserved(before: readonly Quirk[], after: readonly Quirk[]): void {
  if (after.length < before.length) {
    throw new LedgerTamperError(`The ledger lost quirks: ${before.length} before the append, ${after.length} after.`);
  }
  for (const [i, quirk] of before.entries()) {
    if (JSON.stringify(after[i]) === JSON.stringify(quirk)) continue;
    throw new LedgerTamperError(
      `Quirk "${quirk.id}" changed during the append (its ruling was ${quirk.ruling}). An existing ruling is never changed.`,
    );
  }
}
