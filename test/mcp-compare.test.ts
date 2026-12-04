import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import fc from "fast-check";
import { CapsuleRegistry, UnknownCapsuleError } from "../src/mcp/registry.js";
import { CompareUsageError } from "../src/diff/cli.js";
import { compareReplacement } from "../src/mcp/compare.js";
import { askTheDead } from "../src/mcp/ask.js";

const ID = "pumpkin-pricing";
const MANIFEST = "capsules/pumpkin-pricing/capsule.json";

function registry() {
  return new CapsuleRegistry("capsules");
}

/** A module exporting run(inputs), written where compare has to find it by path. */
function tempModule(source: string): string {
  const path = join(mkdtempSync(join(tmpdir(), "seance-mcp-compare-")), "impl.ts");
  writeFileSync(path, source, "utf8");
  return path;
}

/** Imports from a generated module are absolute: it does not live in this project. */
function fileUrl(relative: string): string {
  return pathToFileURL(resolve(relative)).href;
}

/** The replacement that cannot be wrong: it asks the dead system itself. */
const HONEST = tempModule(`
  import { openCapsule } from ${JSON.stringify(fileUrl("src/core/load.ts"))};
  import { serialToIso } from ${JSON.stringify(fileUrl("src/core/oracle.ts"))};
  const dead = openCapsule(${JSON.stringify("capsules/pumpkin-pricing")});
  export function run(inputs) {
    const a = dead.ask(inputs);
    return { ...a, paymentDue: typeof a.paymentDue === "number" ? serialToIso(a.paymentDue) : a.paymentDue };
  }
`);

/** The naive rewrite from the demo: plausible, unit-tested, and lying about rounding. */
const NAIVE = tempModule(`
  import { priceOrder } from ${JSON.stringify(fileUrl("examples/naive-impl.ts"))};
  export const run = (inputs) => priceOrder(inputs);
`);

// --- agreement and divergence (Requirement 1.4) ------------------------------

test("compare reports agreement when the replacement answers what the dead system answers", async () => {
  const report = await compareReplacement(registry(), ID, HONEST, { numRuns: 40 });

  assert.equal(report.result.ok, true);
  assert.equal(report.id, ID);
  assert.equal(report.result.runs, 40);
  assert.equal(report.result.seed, 42);
  assert.deepEqual(report.result.diffs, []);
  assert.equal(report.offer, null);
  assert.match(report.summary, /agrees with the dead system/);
});

test("compare finds the minimal input where the naive rewrite lies, and offers it as an undecided quirk", async () => {
  const report = await compareReplacement(registry(), ID, NAIVE, { numRuns: 200 });

  assert.equal(report.result.ok, false);
  const inputs = report.result.counterexample!;
  assert.ok(inputs, "a divergence reports the input that caused it");
  assert.ok(report.result.diffs.length > 0);

  // The counterexample really does diverge: the dead system stands by its answer.
  const answer = askTheDead(registry(), ID, inputs);
  for (const diff of report.result.diffs) {
    assert.notEqual(answer.outputs[diff.output], diff.replacement);
    assert.equal(answer.outputs[diff.output], diff.dead);
  }

  // Offered, never written: the ledger on disk is untouched and the ruling is undecided.
  assert.equal(report.offer?.quirk?.ruling, "undecided");
  assert.deepEqual(JSON.parse(readFileSync(MANIFEST, "utf8")).quirks, []);
  assert.match(report.note, /record_quirk/);
  assert.match(report.reproduce, /--seed=42/);
});

/** Requirement 2.1: an unknown capsule id names the capsules that exist. */
test("compare on an unknown capsule id errors with the valid ids, before importing anything", async () => {
  await assert.rejects(() => compareReplacement(registry(), "nope", "does/not/exist.ts"), (err: Error) => {
    assert.ok(err instanceof UnknownCapsuleError);
    assert.match(err.message, /pumpkin-pricing/);
    return true;
  });
});

test("compare on a module that cannot be compared says so rather than reporting a divergence", async () => {
  await assert.rejects(() => compareReplacement(registry(), ID, "src/replacements/nothing-here.ts", { root: process.cwd() }), CompareUsageError);
  await assert.rejects(() => compareReplacement(registry(), ID, "examples/naive-impl.ts", { root: process.cwd() }), (err: Error) => {
    assert.ok(err instanceof CompareUsageError);
    assert.match(err.message, /must export run\(inputs\)/);
    return true;
  });
});

test("a relative module path is resolved from the given root, not the working directory", async () => {
  const root = dirname(HONEST);
  const report = await compareReplacement(registry(), ID, "impl.ts", { numRuns: 10, root });
  assert.equal(report.result.ok, true);
  assert.equal(report.modulePath, "impl.ts");
});

// --- determinism -------------------------------------------------------------

/**
 * The same seed finds the same counterexample. Without this, a divergence an
 * agent reports cannot be reproduced by the person who has to rule on it.
 */
test("the same seed reports the same minimal input, for any seed", async () => {
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 1, max: 1_000_000 }), async (seed) => {
      const first = await compareReplacement(registry(), ID, NAIVE, { numRuns: 30, seed });
      const second = await compareReplacement(registry(), ID, NAIVE, { numRuns: 30, seed });
      assert.equal(first.result.seed, seed);
      assert.deepEqual(second.result.counterexample, first.result.counterexample);
      assert.deepEqual(second.result.diffs, first.result.diffs);
    }),
    { numRuns: 4 },
  );
});

/** A comparison types thousands of values into the capsule. The next question must not see them. */
test("compare leaves ask_the_dead answering from the workbook's saved inputs", async () => {
  const reg = registry();
  const before = askTheDead(reg, ID, {});
  await compareReplacement(reg, ID, NAIVE, { numRuns: 50 });
  const after = askTheDead(reg, ID, {});

  assert.deepEqual(after.inputs, before.inputs);
  assert.deepEqual(after.outputs, before.outputs);
});

// --- approval (design: compare is never auto-approved) -----------------------

test("compare is not auto-approved in the workspace MCP config", () => {
  const config = JSON.parse(readFileSync(".kiro/settings/mcp.json", "utf8"));
  const autoApprove: string[] = config.mcpServers.seance.autoApprove;
  assert.ok(!autoApprove.includes("compare"), "compare imports and runs a module, so the user approves each call");
  assert.ok(!autoApprove.includes("record_quirk"));
  assert.ok(autoApprove.includes("ask_the_dead"));
});
