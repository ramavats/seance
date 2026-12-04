/**
 * `compare`: run a replacement against the dead system and say where it lies.
 *
 *   npm run compare -- capsules/pumpkin-pricing src/replacements/pumpkin-pricing/index.ts
 *   npm run compare -- pumpkin-pricing src/replacements/pumpkin-pricing/index.ts --runs=500 --seed=42
 *
 * The module path must export `run(inputs)`: the same question the capsule
 * answers, answered by the replacement.
 *
 * Exit codes (Requirement 4.1):
 *   0  the two sides agreed on every generated input
 *   1  a divergence was found; the report names the minimal input
 *   2  the comparison could not be run at all (bad arguments, no such capsule,
 *      a module that exports no `run`). Not a divergence, and never reported as
 *      one: a run that could not happen must not look like a run that passed.
 *
 * Deterministic end to end. The seed is fixed and printed, so anyone with the
 * capsule can reproduce the same counterexample. No LLM, no network.
 *
 * The ledger is read, never written. A new divergence is printed as the quirk
 * it *would* become, ruled undecided, for a person or an agent to append
 * deliberately (see `record_quirk` on the séance MCP server). A hook that fires
 * on every save must not be able to fill a capsule with quirks nobody asked
 * for.
 */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { CellInput } from "../core/capsule.js";
import { openCapsule } from "../core/load.js";
import { DEFAULT_CAPSULES_ROOT } from "../mcp/registry.js";
import {
  compare,
  DEFAULT_NUM_RUNS,
  DEFAULT_SEED,
  type CompareResult,
  type DeadSystem,
  type Implementation,
} from "./compare.js";
import { exclusionFor, offerQuirk, undecidedQuirks, type Exclusion, type QuirkOffer } from "./ledger.js";

/** Thrown when the comparison cannot be attempted. Exits 2, never 1. */
export class CompareUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CompareUsageError";
  }
}

export const USAGE = "Usage: npm run compare -- <capsule> <module-path> [--runs=N] [--seed=N]";

export interface CompareArgs {
  /** A capsule folder ("capsules/pumpkin-pricing") or just its id. */
  capsule: string;
  /** Path to a module exporting `run(inputs)`, relative to where you ran it. */
  modulePath: string;
  numRuns: number;
  seed: number;
}

/** Read the command line. Unknown flags are an error, not a silent default. */
export function parseArgs(argv: readonly string[]): CompareArgs {
  const positional: string[] = [];
  let numRuns = DEFAULT_NUM_RUNS;
  let seed = DEFAULT_SEED;

  for (const arg of argv) {
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    const [flag, raw] = splitFlag(arg);
    switch (flag) {
      case "--runs":
        numRuns = positiveInteger(flag, raw);
        break;
      case "--seed":
        seed = integer(flag, raw);
        break;
      default:
        throw new CompareUsageError(`Unknown option "${flag}". ${USAGE}`);
    }
  }

  if (positional.length < 2) throw new CompareUsageError(USAGE);
  if (positional.length > 2) {
    throw new CompareUsageError(`Expected a capsule and one module path, got ${positional.length} arguments. ${USAGE}`);
  }
  return { capsule: positional[0], modulePath: positional[1], numRuns, seed };
}

function splitFlag(arg: string): [string, string | undefined] {
  const eq = arg.indexOf("=");
  return eq === -1 ? [arg, undefined] : [arg.slice(0, eq), arg.slice(eq + 1)];
}

function integer(flag: string, raw: string | undefined): number {
  const n = Number(raw);
  if (raw === undefined || raw === "" || !Number.isInteger(n)) {
    throw new CompareUsageError(`${flag} needs a whole number, e.g. ${flag}=42.`);
  }
  return n;
}

function positiveInteger(flag: string, raw: string | undefined): number {
  const n = integer(flag, raw);
  if (n < 1) throw new CompareUsageError(`${flag} needs to be at least 1.`);
  return n;
}

/**
 * Wake the capsule named on the command line.
 *
 * Both spellings work: the folder, as the hooks and the other scripts write it,
 * or the bare id, as the MCP tools name it.
 */
export function openDead(capsule: string): DeadSystem {
  const candidates = [capsule, join(DEFAULT_CAPSULES_ROOT, capsule)];
  const dir = candidates.find((c) => existsSync(join(c, "capsule.json")));
  if (!dir) {
    throw new CompareUsageError(
      `No capsule at ${candidates.map((c) => `"${c}"`).join(" or ")}. Expected a folder containing capsule.json.`,
    );
  }
  return openCapsule(dir);
}

/**
 * Load the replacement. It owes one export: `run(inputs) => outputs`.
 *
 * A module that exports something else is a usage error with its exports
 * listed, because the alternative — comparing against nothing — would report a
 * divergence on every input and blame the wrong thing.
 */
export async function loadImplementation(modulePath: string): Promise<Implementation> {
  const full = resolve(modulePath);
  if (!existsSync(full)) throw new CompareUsageError(`No module at "${modulePath}".`);

  let module: Record<string, unknown>;
  try {
    module = (await import(pathToFileURL(full).href)) as Record<string, unknown>;
  } catch (err) {
    throw new CompareUsageError(`Could not import "${modulePath}": ${err instanceof Error ? err.message : String(err)}`);
  }

  const run = module.run;
  if (typeof run !== "function") {
    const exports = Object.keys(module).filter((k) => k !== "default");
    throw new CompareUsageError(
      `"${modulePath}" must export run(inputs). It exports ${exports.length ? exports.join(", ") : "nothing"}.`,
    );
  }
  return run as Implementation;
}

/** Everything a report needs: the run, what the ledger excused, and what is new. */
export interface ComparisonReport {
  capsuleId: string;
  capsuleTitle: string;
  /** The capsule as it was named on the command line, so the report can quote it back. */
  capsuleArg: string;
  modulePath: string;
  result: CompareResult;
  exclusion: Exclusion;
  /** The quirk this divergence would become, or the one that already covers it. */
  offer: QuirkOffer | null;
  /** Quirks still awaiting a ruling, named so they stay visible. */
  undecided: string[];
}

/** Run the comparison the arguments describe. Returns the report; prints nothing. */
export async function runComparison(args: CompareArgs): Promise<ComparisonReport> {
  const dead = openDead(args.capsule);
  const impl = await loadImplementation(args.modulePath);
  const exclusion = exclusionFor(dead.manifest);

  const result = compare(dead, impl, {
    numRuns: args.numRuns,
    seed: args.seed,
    exclude: exclusion.exclude,
  });

  return {
    capsuleId: dead.manifest.id,
    capsuleTitle: dead.manifest.title,
    capsuleArg: args.capsule,
    modulePath: args.modulePath,
    result,
    exclusion,
    offer: offerQuirk(dead.manifest, result),
    undecided: undecidedQuirks(dead.manifest).map((q) => q.id),
  };
}

/**
 * The report, as lines. Pure, so what the command prints is testable and so the
 * same text can be shown anywhere else.
 */
export function formatReport(report: ComparisonReport): string[] {
  const { result, exclusion } = report;
  const lines: string[] = [
    `${report.capsuleTitle} (${report.capsuleId})`,
    `replacement: ${report.modulePath}`,
    `${result.runs} inputs, seed ${result.seed}`,
  ];

  // A ruling that cannot be applied is a warning, not a silence: the run looks
  // like it honoured the ruling, and it did not.
  for (const quirk of exclusion.withoutExample) {
    lines.push(
      `warning: quirk "${quirk.id}" is ruled fix but gives no example, so nothing could be excluded for it. Add a minimal example to the quirk.`,
    );
  }
  for (const quirk of exclusion.quirks) {
    lines.push(`excluding inputs covered by "${quirk.id}" (ruled fix).`);
  }
  if (result.excluded > 0) {
    lines.push(`${result.excluded} generated inputs were excluded by a fix ruling.`);
  }

  if (result.ok) {
    lines.push("", "The replacement agrees with the dead system on every input tried.");
    if (report.undecided.length > 0) {
      lines.push(
        `Still undecided on the ledger: ${report.undecided.join(", ")}. Agreement here does not settle them.`,
      );
    }
    return lines;
  }

  lines.push("", `DIVERGENCE after ${result.runs} inputs, shrunk ${result.shrinks ?? 0} times.`);
  lines.push(`minimal input: ${formatInputs(result.counterexample ?? {})}`);
  lines.push(
    `reproduce with: npm run compare -- ${report.capsuleArg} ${report.modulePath} --runs=${result.runs} --seed=${result.seed}`,
  );

  if (result.threw !== undefined) {
    lines.push(`the replacement threw instead of answering: ${result.threw}`);
  }
  for (const diff of result.diffs) {
    const tolerance = diff.tolerance ? ` (tolerance ${diff.tolerance})` : "";
    lines.push(
      `  ${diff.output} (${diff.cell}): dead system says ${render(diff.dead)}, replacement says ${render(diff.replacement)}${tolerance}`,
    );
  }

  const offer = report.offer;
  if (offer) {
    lines.push("", offer.note);
    // An offered quirk has no id yet — the capsule's writer mints that on
    // append — so it is shown by what it says, not by what it is called.
    if (offer.quirk) lines.push(`would record, ruled undecided: ${offer.quirk.summary}`);
  }
  return lines;
}

/** The inputs as `ask` would take them, so a counterexample can be pasted straight in. */
export function formatInputs(inputs: Record<string, CellInput>): string {
  return Object.entries(inputs)
    .map(([name, value]) => `${name}=${value === null || value === "" ? "" : String(value)}`)
    .join(" ");
}

function render(value: unknown): string {
  if (value === null) return "blank";
  return typeof value === "string" ? `"${value}"` : String(value);
}

/** Print the report and return the exit code: 0 agreement, 1 divergence. */
export async function main(argv: readonly string[]): Promise<number> {
  const args = parseArgs(argv);
  const report = await runComparison(args);
  console.log(formatReport(report).join("\n"));
  return report.result.ok ? 0 : 1;
}

/** Run only when invoked as a command, so tests can import this module. */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err: unknown) => {
      console.error(err instanceof CompareUsageError ? err.message : err);
      // 2, not 1: nothing was compared, so nothing agreed or disagreed.
      process.exit(2);
    },
  );
}
