import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CapsuleManifest, CellInput, CellOutput, Quirk } from "../src/core/capsule.js";
import { compare, type CompareResult, type DeadSystem } from "../src/diff/compare.js";
import {
  LedgerTamperError,
  appendUndecidedQuirk,
  assertRulingsPreserved,
  exclusionFor,
  findQuirkFor,
  inputsMatchQuirk,
  offerQuirk,
  quirkOutputs,
  summarise,
  undecidedQuirks,
} from "../src/diff/ledger.js";
import { CapsuleRegistry } from "../src/mcp/registry.js";

/** A dead system whose answers are known by construction: n in, n out. */
function syntheticDead(quirks: Quirk[] = []): DeadSystem {
  const manifest: CapsuleManifest = {
    id: "synthetic",
    title: "Synthetic",
    description: "A stand-in dead system whose answers are known by construction.",
    kind: "spreadsheet",
    workbook: "none.xlsx",
    sheet: "S",
    inputs: [
      { name: "n", cell: "A1", type: "integer", min: 0, max: 10 },
      { name: "tier", cell: "A2", type: "text", options: ["gold", "silver"], allowBlank: true },
    ],
    outputs: [
      { name: "total", cell: "B1", type: "number" },
      { name: "credit", cell: "B2", type: "number" },
    ],
    quirks,
  };
  return {
    manifest,
    ask: (inputs): Record<string, CellOutput> => ({ total: Number(inputs.n), credit: 0 }),
  };
}

const quirkFor = (over: Partial<Quirk>): Quirk => ({
  id: "a-quirk",
  summary: "total is wrong at n = 7",
  example: { n: 7 },
  ruling: "undecided",
  ...over,
});

// --- matching ----------------------------------------------------------------

test("an example matches inputs that agree on every value it names, whatever the rest are", () => {
  const quirk = quirkFor({ example: { n: 7 } });
  assert.equal(inputsMatchQuirk(quirk, { n: 7, tier: "gold" }), true);
  assert.equal(inputsMatchQuirk(quirk, { n: 7, tier: null }), true);
  assert.equal(inputsMatchQuirk(quirk, { n: 8, tier: "gold" }), false);
});

test("a blank cell and an empty string are the same value to the ledger", () => {
  const quirk = quirkFor({ example: { tier: null } });
  assert.equal(inputsMatchQuirk(quirk, { n: 1, tier: "" }), true);
  assert.equal(inputsMatchQuirk(quirk, { n: 1, tier: null }), true);
  assert.equal(inputsMatchQuirk(quirk, { n: 1, tier: "gold" }), false);
});

test("a quirk with no example states no condition and matches nothing", () => {
  assert.equal(inputsMatchQuirk(quirkFor({ example: undefined }), { n: 7 }), false);
  assert.equal(inputsMatchQuirk(quirkFor({ example: {} }), { n: 7 }), false);
});

test("a quirk is about the outputs its summary names, by name or by cell", () => {
  const { manifest } = syntheticDead();
  assert.deepEqual(quirkOutputs(manifest, quirkFor({ summary: "total is wrong at n = 7" })), ["total"]);
  assert.deepEqual(quirkOutputs(manifest, quirkFor({ summary: "B2 rounds halves away from zero" })), ["credit"]);
  assert.deepEqual(quirkOutputs(manifest, quirkFor({ summary: "total and credit both drift" })), ["total", "credit"]);
  // A summary naming no output is about the system as a whole.
  assert.deepEqual(quirkOutputs(manifest, quirkFor({ summary: "everything is odd here" })), []);
  // Whole words only: "subtotal" must not count as "total".
  assert.deepEqual(quirkOutputs(manifest, quirkFor({ summary: "the subtotals drift" })), []);
});

test("a counterexample is matched to a quirk by example and output, regardless of its ruling", () => {
  const credit = quirkFor({ id: "credit-quirk", summary: "credit is wrong at n = 7", ruling: "reproduce" });
  const total = quirkFor({ id: "total-quirk", summary: "total is wrong at n = 7", ruling: "undecided" });
  const { manifest } = syntheticDead([credit, total]);
  const diffs = [{ output: "total", cell: "B1", dead: 7, replacement: 8 }];

  assert.equal(findQuirkFor(manifest, { n: 7 }, diffs)?.id, "total-quirk");
  // Right output, wrong inputs: not this quirk.
  assert.equal(findQuirkFor(manifest, { n: 8 }, diffs), undefined);
  // Right inputs, but no quirk is about this output.
  assert.equal(findQuirkFor(manifest, { n: 7 }, [{ output: "other", cell: "B9", dead: 1, replacement: 2 }]), undefined);
});

// --- exclusion (Requirement 2.4) ---------------------------------------------

test("only a fix ruling excludes anything", () => {
  const fix = quirkFor({ id: "fix-me", ruling: "fix", example: { n: 7 } });
  const reproduce = quirkFor({ id: "keep-it", ruling: "reproduce", example: { n: 3 } });
  const undecided = quirkFor({ id: "open", ruling: "undecided", example: { n: 4 } });
  const { manifest } = syntheticDead([fix, reproduce, undecided]);

  const exclusion = exclusionFor(manifest);
  assert.deepEqual(exclusion.quirks.map((q) => q.id), ["fix-me"]);
  assert.equal(exclusion.exclude({ n: 7 }), true);
  assert.equal(exclusion.exclude({ n: 3 }), false, "a reproduce ruling must not excuse anything");
  assert.equal(exclusion.exclude({ n: 4 }), false, "an undecided quirk must not excuse anything");
});

test("a fix ruling with no example excludes nothing and is reported as such", () => {
  const { manifest } = syntheticDead([quirkFor({ id: "vague-fix", ruling: "fix", example: undefined })]);
  const exclusion = exclusionFor(manifest);
  assert.deepEqual(exclusion.quirks, []);
  assert.deepEqual(exclusion.withoutExample.map((q) => q.id), ["vague-fix"]);
  assert.equal(exclusion.exclude({ n: 7 }), false);
});

test("a fix ruling turns a divergence into a reported exclusion count", () => {
  const dead = syntheticDead([quirkFor({ id: "n-7-is-wrong", summary: "total is wrong at n = 7", ruling: "fix" })]);
  // A replacement that is right everywhere except the input the quirk names.
  const impl = (i: Record<string, CellInput>) => ({ total: i.n === 7 ? -1 : Number(i.n), credit: 0 });

  const strict = compare(dead, impl, { numRuns: 300, seed: 42 });
  assert.equal(strict.ok, false, "without the ruling applied, n = 7 must diverge");
  assert.equal(strict.counterexample?.n, 7);

  const ruled = compare(dead, impl, { numRuns: 300, seed: 42, exclude: exclusionFor(dead.manifest).exclude });
  assert.equal(ruled.ok, true, JSON.stringify(ruled.diffs));
  assert.ok(ruled.excluded > 0, "the excluded inputs must be counted and reported");
});

// --- offering a quirk (Requirement 3.1) --------------------------------------

test("a new divergence is offered as a quirk ruled undecided, with the minimal example", () => {
  const dead = syntheticDead();
  const result = compare(dead, (i) => ({ total: Number(i.n) + 1, credit: 0 }), { numRuns: 50, seed: 42 });
  assert.equal(result.ok, false);

  const offer = offerQuirk(dead.manifest, result);
  assert.ok(offer, "a divergence must be offered");
  assert.ok(offer.quirk, "a new divergence must produce a quirk to append");
  assert.equal(offer.quirk.ruling, "undecided");
  assert.equal(offer.quirk.id, "", "the id is minted by the writer, not the offer");
  // The example replays the shrunk counterexample exactly.
  assert.deepEqual(offer.quirk.example, result.counterexample);
  assert.match(offer.quirk.summary, /total is .* in the dead system but .* in the replacement/);
  assert.match(offer.note, /undecided/);
});

test("a divergence already on the ledger is not offered again, and its ruling is quoted", () => {
  const dead = syntheticDead();
  const result = compare(dead, (i) => ({ total: Number(i.n) + 1, credit: 0 }), { numRuns: 50, seed: 42 });
  const example = { ...result.counterexample! };

  const known = syntheticDead([
    { id: "known-total-drift", summary: "total drifts by one", example, ruling: "reproduce", ruledBy: "Dana (owner)" },
  ]);
  const offer = offerQuirk(known.manifest, result);
  assert.ok(offer);
  assert.equal(offer.quirk, null, "an existing quirk is never rewritten");
  assert.equal(offer.existing?.id, "known-total-drift");
  assert.match(offer.note, /ruled reproduce by Dana/);
});

test("an undecided quirk on the ledger is never presented as settled", () => {
  const dead = syntheticDead();
  const result = compare(dead, (i) => ({ total: Number(i.n) + 1, credit: 0 }), { numRuns: 50, seed: 42 });
  const known = syntheticDead([
    { id: "open-total-drift", summary: "total drifts by one", example: { ...result.counterexample! }, ruling: "undecided" },
  ]);

  const offer = offerQuirk(known.manifest, result)!;
  assert.equal(offer.existing?.ruling, "undecided");
  assert.match(offer.note, /does not excuse|still undecided/);
  assert.deepEqual(undecidedQuirks(known.manifest).map((q) => q.id), ["open-total-drift"]);
});

test("a run that agreed offers nothing", () => {
  const dead = syntheticDead();
  const result = compare(dead, (i) => ({ total: Number(i.n), credit: 0 }), { numRuns: 20, seed: 42 });
  assert.equal(result.ok, true);
  assert.equal(offerQuirk(dead.manifest, result), null);
});

test("a replacement that threw is summarised as having thrown", () => {
  const result: CompareResult = {
    ok: false,
    runs: 1,
    seed: 42,
    counterexample: { n: 1 },
    diffs: [{ output: "total", cell: "B1", dead: 1, replacement: null }],
    threw: "not implemented",
    excluded: 0,
  };
  assert.match(summarise(result), /threw instead of answering: not implemented/);
});

// --- never change a ruling (Requirement 3.2) ---------------------------------

/** Appends work on a copy: the capsules the demo depends on are never touched. */
function tempCapsule(quirks?: unknown[]): { manifestPath: string; registry: CapsuleRegistry } {
  const root = mkdtempSync(join(tmpdir(), "seance-ledger-"));
  const dir = join(root, "pumpkin-pricing");
  mkdirSync(dir);
  copyFileSync("capsules/pumpkin-pricing/workbook.xlsx", join(dir, "workbook.xlsx"));
  const manifestPath = join(dir, "capsule.json");
  copyFileSync("capsules/pumpkin-pricing/capsule.json", manifestPath);
  if (quirks) {
    const raw = readFileSync(manifestPath, "utf8");
    writeFileSync(manifestPath, raw.replace('"quirks": []', `"quirks": ${JSON.stringify(quirks, null, 2).split("\n").join("\n  ")}`));
  }
  return { manifestPath, registry: new CapsuleRegistry(root) };
}

const ruledQuirk = {
  id: "round-half-away-from-zero",
  summary: "damageCredit rounds halves away from zero",
  example: { quantity: 1, unitPrice: 7, returnedUnits: 3 },
  ruling: "reproduce",
  ruledBy: "Dana (owner)",
  reason: "Customers were credited this way for five years.",
};

test("an offered quirk is appended as undecided and existing rulings come back untouched", async () => {
  const { manifestPath, registry } = tempCapsule([ruledQuirk]);
  const offer = {
    quirk: { id: "", summary: "orderTotal is 500 in the dead system but 499 in the replacement", example: { quantity: 2, unitPrice: 3 }, ruling: "undecided" as const },
    note: "offered",
  };

  const appended = await appendUndecidedQuirk(registry, "pumpkin-pricing", offer);
  assert.equal(appended.quirk.ruling, "undecided");
  assert.ok(appended.quirk.id, "the writer mints an id");
  assert.deepEqual(appended.quirk.example, { quantity: 2, unitPrice: 3 });
  assert.deepEqual(appended.undecidedQuirks, [appended.quirk.id]);

  const written = JSON.parse(readFileSync(manifestPath, "utf8"));
  assert.equal(written.quirks.length, 2);
  assert.deepEqual(written.quirks[0], ruledQuirk, "the ruled quirk must come back identical");
});

test("appending a divergence the ledger already records is refused", async () => {
  const { manifestPath, registry } = tempCapsule([ruledQuirk]);
  await assert.rejects(
    () => appendUndecidedQuirk(registry, "pumpkin-pricing", { quirk: null, existing: ruledQuirk as Quirk, note: "known" }),
    (err: unknown) => {
      assert.ok(err instanceof LedgerTamperError);
      assert.match(err.message, /round-half-away-from-zero/);
      return true;
    },
  );
  assert.equal(JSON.parse(readFileSync(manifestPath, "utf8")).quirks.length, 1);
});

test("a changed ruling is an error, not a surprise", () => {
  const before = [ruledQuirk as Quirk];
  assert.doesNotThrow(() => assertRulingsPreserved(before, [ruledQuirk as Quirk, quirkFor({})]));
  assert.throws(
    () => assertRulingsPreserved(before, [{ ...(ruledQuirk as Quirk), ruling: "fix" }]),
    (err: unknown) => {
      assert.ok(err instanceof LedgerTamperError);
      assert.match(err.message, /its ruling was reproduce/);
      return true;
    },
  );
  assert.throws(() => assertRulingsPreserved(before, []), LedgerTamperError);
});
