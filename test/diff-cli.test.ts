import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { CapsuleManifest, Quirk } from "../src/core/capsule.js";
import { DEFAULT_NUM_RUNS, DEFAULT_SEED } from "../src/diff/compare.js";
import { exclusionFor } from "../src/diff/ledger.js";
import {
  CompareUsageError,
  formatInputs,
  formatReport,
  loadImplementation,
  main,
  openDead,
  parseArgs,
  type ComparisonReport,
} from "../src/diff/cli.js";

const CAPSULE = "capsules/pumpkin-pricing";

/** A module exporting run(inputs), written where the CLI has to find it by path. */
function tempModule(source: string): string {
  const path = join(mkdtempSync(join(tmpdir(), "seance-cli-")), "impl.ts");
  writeFileSync(path, source, "utf8");
  return path;
}

/** Imports from a generated module are absolute: it does not live in this project. */
function fileUrl(relative: string): string {
  return pathToFileURL(resolve(relative)).href;
}

// --- arguments ---------------------------------------------------------------

test("parseArgs takes a capsule and a module path, with the demo seed by default", () => {
  const args = parseArgs([CAPSULE, "src/replacements/pumpkin-pricing/index.ts"]);
  assert.equal(args.capsule, CAPSULE);
  assert.equal(args.modulePath, "src/replacements/pumpkin-pricing/index.ts");
  assert.equal(args.seed, DEFAULT_SEED);
  assert.equal(args.numRuns, DEFAULT_NUM_RUNS);
});

test("parseArgs reads --runs and --seed", () => {
  const args = parseArgs(["--runs=50", CAPSULE, "impl.ts", "--seed=7"]);
  assert.equal(args.numRuns, 50);
  assert.equal(args.seed, 7);
});

test("parseArgs refuses arguments it cannot honour", () => {
  assert.throws(() => parseArgs([CAPSULE]), CompareUsageError);
  assert.throws(() => parseArgs([CAPSULE, "a.ts", "b.ts"]), CompareUsageError);
  assert.throws(() => parseArgs([CAPSULE, "a.ts", "--runs=0"]), CompareUsageError);
  assert.throws(() => parseArgs([CAPSULE, "a.ts", "--runs=many"]), CompareUsageError);
  assert.throws(() => parseArgs([CAPSULE, "a.ts", "--oops"]), CompareUsageError);
});

test("openDead accepts the capsule folder or the bare id", () => {
  assert.equal(openDead(CAPSULE).manifest.id, "pumpkin-pricing");
  assert.equal(openDead("pumpkin-pricing").manifest.id, "pumpkin-pricing");
  assert.throws(() => openDead("no-such-capsule"), CompareUsageError);
});

// --- loading the replacement -------------------------------------------------

test("loadImplementation returns the module's run function", async () => {
  const path = tempModule("export const run = (inputs) => ({ subtotal: inputs.quantity });");
  const run = await loadImplementation(path);
  assert.deepEqual(run({ quantity: 3 }), { subtotal: 3 });
});

test("loadImplementation names the exports when there is no run", async () => {
  await assert.rejects(() => loadImplementation("examples/naive-impl.ts"), (err: Error) => {
    assert.ok(err instanceof CompareUsageError);
    assert.match(err.message, /must export run\(inputs\)/);
    assert.match(err.message, /priceOrder/);
    return true;
  });
  await assert.rejects(() => loadImplementation("examples/nothing-here.ts"), CompareUsageError);
});

// --- exit codes (Requirement 4.1) -------------------------------------------

test("a replacement that answers what the dead system answered exits 0", async () => {
  const path = tempModule(`
    import { openCapsule } from ${JSON.stringify(fileUrl("src/core/load.ts"))};
    import { serialToIso } from ${JSON.stringify(fileUrl("src/core/oracle.ts"))};
    const dead = openCapsule(${JSON.stringify(CAPSULE)});
    export function run(inputs) {
      const a = dead.ask(inputs);
      return { ...a, paymentDue: typeof a.paymentDue === "number" ? serialToIso(a.paymentDue) : a.paymentDue };
    }
  `);
  assert.equal(await main([CAPSULE, path, "--runs=40"]), 0);
});

test("a replacement that disagrees exits 1", async () => {
  const path = tempModule("export const run = () => ({ subtotal: 0 });");
  assert.equal(await main([CAPSULE, path, "--runs=40"]), 1);
});

test("a replacement that throws exits 1 rather than crashing the run", async () => {
  const path = tempModule('export const run = () => { throw new Error("not written yet"); };');
  assert.equal(await main([CAPSULE, path, "--runs=10"]), 1);
});

// --- the report --------------------------------------------------------------

const manifest = openDead(CAPSULE).manifest as CapsuleManifest;

function reportFor(overrides: Partial<ComparisonReport>, quirks: Quirk[] = []): ComparisonReport {
  return {
    capsuleId: "pumpkin-pricing",
    capsuleTitle: "Pumpkin Patch Wholesale: order pricing",
    capsuleArg: CAPSULE,
    modulePath: "src/replacements/pumpkin-pricing/index.ts",
    result: { ok: true, runs: 2000, seed: 42, diffs: [], excluded: 0 },
    exclusion: exclusionFor({ ...manifest, quirks }),
    offer: null,
    undecided: [],
    ...overrides,
  };
}

test("agreement is reported with the seed, and never settles an undecided quirk", () => {
  const text = formatReport(reportFor({ undecided: ["round-half-away-from-zero"] })).join("\n");
  assert.match(text, /2000 inputs, seed 42/);
  assert.match(text, /agrees with the dead system/);
  assert.match(text, /Still undecided on the ledger: round-half-away-from-zero/);
});

test("a divergence is reported with the minimal input, both answers and how to repeat it", () => {
  const text = formatReport(
    reportFor({
      result: {
        ok: false,
        runs: 2000,
        seed: 42,
        shrinks: 9,
        excluded: 0,
        counterexample: { quantity: 1, unitPrice: 21, tier: null, returnedUnits: 1 },
        diffs: [{ output: "orderTotal", cell: "B14", dead: -11, replacement: -10 }],
      },
      offer: {
        quirk: { id: "", summary: "orderTotal is -11 in the dead system but -10 in the replacement", ruling: "undecided" },
        note: "Nothing on the ledger covers this divergence.",
      },
    }),
  ).join("\n");

  assert.match(text, /DIVERGENCE after 2000 inputs, shrunk 9 times/);
  assert.match(text, /quantity=1 unitPrice=21 tier= returnedUnits=1/);
  assert.match(text, /orderTotal \(B14\): dead system says -11, replacement says -10/);
  assert.match(text, /--seed=42/);
  // An offered quirk has no id yet, so the report shows what it says.
  assert.match(text, /would record, ruled undecided: orderTotal is -11/);
});

/** Requirement 2.4: a fix ruling excludes inputs, and says how many. */
test("fix rulings are reported, and one without an example is a warning", () => {
  const quirks: Quirk[] = [
    { id: "negative-total", summary: "orderTotal goes negative", ruling: "fix", example: { quantity: 1 } },
    { id: "vague-fix", summary: "something about freeShipping", ruling: "fix" },
  ];
  const text = formatReport(
    reportFor({ result: { ok: true, runs: 2000, seed: 42, diffs: [], excluded: 37 } }, quirks),
  ).join("\n");

  assert.match(text, /excluding inputs covered by "negative-total" \(ruled fix\)/);
  assert.match(text, /37 generated inputs were excluded by a fix ruling/);
  assert.match(text, /warning: quirk "vague-fix" is ruled fix but gives no example/);
});

test("formatInputs writes blanks the way ask takes them", () => {
  assert.equal(formatInputs({ tier: null, quantity: 2, orderDate: "2024-02-29" }), "tier= quantity=2 orderDate=2024-02-29");
});
