/**
 * compare: run a replacement against the dead system and report where it lies
 * (Requirement 1.4).
 *
 * This is the same differential comparison the `npm run compare` command does —
 * the generators, the shrinking, the tolerances, the ISO date handling and the
 * quirks ledger all come from src/diff — offered to an agent over MCP so it can
 * check its own work without leaving the conversation. The human-readable
 * `summary` is the exact text the CLI prints, so a divergence reads the same way
 * wherever it is seen.
 *
 * Two things this tool does not do:
 *
 *   - It never writes. A new divergence comes back as the quirk it *would*
 *     become, ruled `undecided`; appending it is a separate, deliberate
 *     `record_quirk` call, because a capsule must not fill up with quirks
 *     nobody asked for.
 *   - It never rules. A quirk ruled `fix` excuses the inputs its example names,
 *     and nothing else; an undecided quirk excuses nothing at all.
 *
 * Unlike the read tools, this one imports the module it is given, which runs
 * that module's code in the server process. That is why `compare` is not in
 * `autoApprove`: the user sees the call, and the path in it, first.
 *
 * Node-only (it reads the filesystem and imports modules). Deterministic: the
 * seed is fixed and reported. No LLM, no network.
 */
import { isAbsolute, resolve } from "node:path";
import { compare, DEFAULT_NUM_RUNS, DEFAULT_SEED, type CompareResult } from "../diff/compare.js";
import { formatReport, loadImplementation, type ComparisonReport } from "../diff/cli.js";
import { exclusionFor, offerQuirk, undecidedQuirks, type QuirkOffer } from "../diff/ledger.js";
import type { CapsuleRegistry } from "./registry.js";

export interface CompareToolOptions {
  numRuns?: number;
  seed?: number;
  /**
   * Where a relative `modulePath` is resolved from. The server passes the repo
   * root, so a client's working directory cannot change what gets compared.
   */
  root?: string;
}

export interface CompareReport {
  id: string;
  title: string;
  /** The path as the caller wrote it, so the report can quote it back. */
  modulePath: string;
  /** The run itself: agreement or the shrunk minimal input that diverges. */
  result: CompareResult;
  /** Quirks ruled `fix` whose example excluded inputs from this run. */
  excludedQuirks: string[];
  /** Quirks ruled `fix` with no example, so the ruling could not be applied. */
  quirksWithoutExample: string[];
  /** Quirks still awaiting a human ruling. Agreement here does not settle them. */
  undecidedQuirks: string[];
  /** The quirk this divergence would become, or the one already covering it. Never written. */
  offer: QuirkOffer | null;
  /** The command that reproduces this exact run. */
  reproduce: string;
  /** The report as the CLI prints it, for showing a person. */
  summary: string;
  note: string;
}

/**
 * Compare a replacement module with a capsule's dead system.
 *
 * The module must export `run(inputs)`: the same question the capsule answers,
 * answered by the replacement. Throws `UnknownCapsuleError` for an unknown
 * capsule id and `CompareUsageError` for a module that cannot be compared;
 * both messages list what would have been valid (Requirement 2.1).
 */
export async function compareReplacement(
  registry: CapsuleRegistry,
  id: string,
  modulePath: string,
  options: CompareToolOptions = {},
): Promise<CompareReport> {
  // First, so an unknown id fails before any module code is imported.
  const oracle = registry.oracle(id);
  const manifest = oracle.manifest;

  const numRuns = options.numRuns ?? DEFAULT_NUM_RUNS;
  const seed = options.seed ?? DEFAULT_SEED;
  const root = options.root;
  const resolved = root && !isAbsolute(modulePath) ? resolve(root, modulePath) : modulePath;
  const impl = await loadImplementation(resolved);

  const exclusion = exclusionFor(manifest);
  let result: CompareResult;
  try {
    result = compare(oracle, impl, { numRuns, seed, exclude: exclusion.exclude });
  } finally {
    // The comparison typed thousands of values into the cached oracle. The
    // files on disk did not change, so the registry's mtime stamp would hand
    // that dirtied oracle to the next ask_the_dead; drop it instead, so every
    // tool keeps starting from the workbook as it was saved.
    registry.invalidate(id);
  }

  const cliReport: ComparisonReport = {
    capsuleId: manifest.id,
    capsuleTitle: manifest.title,
    capsuleArg: manifest.id,
    modulePath,
    result,
    exclusion,
    offer: offerQuirk(manifest, result),
    undecided: undecidedQuirks(manifest).map((q) => q.id),
  };

  return {
    id: manifest.id,
    title: manifest.title,
    modulePath,
    result,
    excludedQuirks: exclusion.quirks.map((q) => q.id),
    quirksWithoutExample: exclusion.withoutExample.map((q) => q.id),
    undecidedQuirks: cliReport.undecided,
    offer: cliReport.offer,
    reproduce: `npm run compare -- ${manifest.id} ${modulePath} --runs=${result.runs} --seed=${result.seed}`,
    summary: formatReport(cliReport).join("\n"),
    note: noteFor(result, cliReport.undecided),
  };
}

/** What to do about this result, said plainly. */
function noteFor(result: CompareResult, undecided: string[]): string {
  if (!result.ok) {
    return "Treat this divergence as a failing test. Call explain_divergence with the minimal input to see the formula the dead system used and the values it read. Nothing was written: if the dead system's behaviour here looks like a bug, call record_quirk to put it on the ledger as an open question for a person to rule on.";
  }
  const settled = "The replacement agrees with the dead system on every input tried, at this seed and this many runs.";
  return undecided.length
    ? `${settled} Still undecided on the ledger: ${undecided.join(", ")}. Agreement does not settle them; only a person can rule.`
    : settled;
}
