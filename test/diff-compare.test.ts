import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { CapsuleManifest, CellInput, CellOutput } from "../src/core/capsule.js";
import { Oracle, isoToSerial } from "../src/core/oracle.js";
import { openCapsule } from "../src/core/load.js";
import { agree, compare, diffInputs, normaliseOutput, type DeadSystem } from "../src/diff/compare.js";

const CAPSULE = "capsules/pumpkin-pricing";
const dead = openCapsule(CAPSULE);

/** A second, independent oracle: the "replacement" that happens to be right. */
function freshOracle(): Oracle {
  const manifest = JSON.parse(readFileSync(`${CAPSULE}/capsule.json`, "utf8")) as CapsuleManifest;
  const bytes = readFileSync(`${CAPSULE}/${manifest.workbook}`);
  return Oracle.fromBytes(manifest, new Uint8Array(bytes));
}

/** A dead system with no workbook behind it, for exercising the comparison rules. */
const SERIAL_2020 = isoToSerial("2020-01-01");
const synthetic: CapsuleManifest = {
  id: "synthetic",
  title: "Synthetic",
  description: "A stand-in dead system whose answers are known by construction.",
  kind: "spreadsheet",
  workbook: "none.xlsx",
  sheet: "S",
  inputs: [{ name: "n", cell: "A1", type: "integer", min: 0, max: 10 }],
  outputs: [
    { name: "exact", cell: "B1", type: "number" },
    { name: "loose", cell: "B2", type: "number", tolerance: 0.01 },
    { name: "when", cell: "B3", type: "date" },
  ],
  quirks: [],
};
const syntheticDead: DeadSystem = {
  manifest: synthetic,
  ask: (inputs): Record<string, CellOutput> => ({ exact: Number(inputs.n), loose: Number(inputs.n), when: SERIAL_2020 }),
};

test("a replacement that answers like the dead system never diverges", () => {
  const mine = freshOracle();
  const result = compare(dead, (inputs) => mine.ask(inputs), { numRuns: 150, seed: 42 });
  assert.equal(result.ok, true, JSON.stringify(result.diffs));
  assert.deepEqual(result.diffs, []);
  assert.equal(result.runs, 150);
  assert.equal(result.seed, 42);
  assert.equal(result.excluded, 0);
  assert.equal(result.counterexample, undefined);
});

test("a divergence reports the minimal input, the dead value and the replacement value", () => {
  const mine = freshOracle();
  const result = compare(
    dead,
    (inputs) => ({ ...mine.ask(inputs), orderTotal: Number(mine.ask(inputs).orderTotal) + 0.01 }),
    { numRuns: 30, seed: 42 },
  );
  assert.equal(result.ok, false);
  assert.ok(result.counterexample, "no counterexample reported");
  // Every declared input is present in the counterexample, so it can be replayed.
  assert.deepEqual(Object.keys(result.counterexample!).sort(), dead.manifest.inputs.map((i) => i.name).sort());
  assert.equal(result.diffs.length, 1);
  const [diff] = result.diffs;
  assert.equal(diff.output, "orderTotal");
  assert.equal(diff.cell, "B14");
  assert.ok(typeof diff.dead === "number" && typeof diff.replacement === "number");
  assert.ok(Math.abs((diff.replacement as number) - (diff.dead as number) - 0.01) < 1e-9);
});

test("the same seed reproduces the same counterexample", () => {
  const lie = (o: Oracle) => (inputs: Record<string, CellInput>) => ({ ...o.ask(inputs), subtotal: -1 });
  const first = compare(dead, lie(freshOracle()), { numRuns: 30, seed: 7 });
  const second = compare(dead, lie(freshOracle()), { numRuns: 30, seed: 7 });
  assert.equal(first.ok, false);
  assert.deepEqual(first.counterexample, second.counterexample);
  assert.deepEqual(first.diffs, second.diffs);
  assert.equal(first.runs, second.runs);
});

test("a replacement that throws is reported as a divergence, not an exception", () => {
  const result = compare(dead, () => {
    throw new Error("not implemented");
  }, { numRuns: 10, seed: 42 });
  assert.equal(result.ok, false);
  assert.equal(result.threw, "not implemented");
  assert.equal(result.diffs.length, dead.manifest.outputs.length);
});

test("numbers agree within the output's declared tolerance and not outside it", () => {
  const within = compare(syntheticDead, (i) => ({ exact: Number(i.n), loose: Number(i.n) + 0.009, when: SERIAL_2020 }), { numRuns: 50, seed: 42 });
  assert.equal(within.ok, true, JSON.stringify(within.diffs));

  const outside = compare(syntheticDead, (i) => ({ exact: Number(i.n), loose: Number(i.n) + 0.02, when: SERIAL_2020 }), { numRuns: 50, seed: 42 });
  assert.equal(outside.ok, false);
  assert.deepEqual(outside.diffs.map((d) => d.output), ["loose"]);
  assert.equal(outside.diffs[0].tolerance, 0.01);
});

test("an output with no declared tolerance is compared exactly", () => {
  const result = compare(syntheticDead, (i) => ({ exact: Number(i.n) + 1e-9, loose: Number(i.n), when: SERIAL_2020 }), { numRuns: 20, seed: 42 });
  assert.equal(result.ok, false);
  assert.deepEqual(result.diffs.map((d) => d.output), ["exact"]);
});

test("a date output agrees whether the replacement answers in ISO, a serial number or a Date", () => {
  const answers = [SERIAL_2020, "2020-01-01", new Date("2020-01-01T00:00:00Z")];
  for (const when of answers) {
    const result = compare(syntheticDead, (i) => ({ exact: Number(i.n), loose: Number(i.n), when }), { numRuns: 20, seed: 42 });
    assert.equal(result.ok, true, `${String(when)} did not agree: ${JSON.stringify(result.diffs)}`);
  }
  const wrong = compare(syntheticDead, (i) => ({ exact: Number(i.n), loose: Number(i.n), when: "2020-01-02" }), { numRuns: 20, seed: 42 });
  assert.equal(wrong.ok, false);
  assert.deepEqual(wrong.diffs, [{ output: "when", cell: "B3", dead: "2020-01-01", replacement: "2020-01-02", tolerance: undefined }]);
});

test("excluded inputs are skipped and counted", () => {
  const impl = (i: Record<string, CellInput>) => ({
    exact: Number(i.n) > 5 ? -1 : Number(i.n),
    loose: Number(i.n),
    when: SERIAL_2020,
  });
  const diverges = compare(syntheticDead, impl, { numRuns: 200, seed: 42 });
  assert.equal(diverges.ok, false);
  assert.equal(diverges.excluded, 0);

  const excluded = compare(syntheticDead, impl, { numRuns: 200, seed: 42, exclude: (i) => Number(i.n) > 5 });
  assert.equal(excluded.ok, true, JSON.stringify(excluded.diffs));
  assert.ok(excluded.excluded > 0, "nothing was reported as excluded");
});

test("a spreadsheet error is compared as its code", () => {
  const spec = { name: "x", cell: "B1", type: "number" as const };
  assert.equal(normaliseOutput(spec, { error: "#DIV/0!" }), "#DIV/0!");
  assert.ok(agree(spec, "#DIV/0!", "#DIV/0!"));
  assert.ok(!agree(spec, "#DIV/0!", 0));
});

test("a missing output counts as blank, so leaving one out is a divergence", () => {
  const { diffs } = diffInputs(syntheticDead, () => ({ loose: 3, when: SERIAL_2020 }), { n: 3 });
  assert.deepEqual(diffs.map((d) => d.output), ["exact"]);
  assert.equal(diffs[0].replacement, null);
});
