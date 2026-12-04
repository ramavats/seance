/**
 * The ruling cards and the requirements they write (playground Requirements
 * 3.1, 3.2).
 *
 * Both are plain functions over capsule data, so the words a judge reads in the
 * browser can be checked here, in Node, against a real séance: the run below is
 * the same `compare(dead, naive, seed 42)` the worker holds, so the card under
 * test is the card the page shows.
 *
 * The property at the end is about the shape of the generated requirement:
 * whatever the order and whatever the disagreement, a ruling must produce one
 * EARS sentence that names the value the ruling chose. A requirement that comes
 * out malformed, or that quietly names the wrong side's value, would be worse
 * than no requirement at all — it would be a specification of a system nobody
 * can consult any more.
 *
 * **Validates: Requirements 3.1, 3.2**
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import type { CapsuleManifest, CellInput, Quirk } from "../src/core/capsule.js";
import { isoToSerial } from "../src/core/oracle.js";
import { openCapsule } from "../src/core/load.js";
import { compare, DEFAULT_SEED, type CompareResult, type OutputDiff } from "../src/diff/compare.js";
import { naive } from "../examples/naive-cases.js";
import { normaliseAnswers } from "../playground/src/compare-view.js";
import { formatOutput } from "../playground/src/format.js";
import type { SeanceVerdict } from "../playground/src/seance-protocol.js";
import {
  CARD_QUESTION,
  cardFor,
  cardSubject,
  decisionsFor,
  describeInputValue,
  earsRequirement,
  ledgerCards,
  rulingNote,
  verdictCard,
  type Decision,
} from "../playground/src/rulings.js";

const oracle = openCapsule("capsules/pumpkin-pricing");
const manifest = oracle.manifest;

/** The verdict the worker would post for a comparison result. */
function asVerdict(result: CompareResult): SeanceVerdict {
  const counterexample = result.counterexample;
  return {
    type: "verdict",
    ok: result.ok,
    runs: result.runs,
    seed: result.seed,
    shrinks: result.shrinks ?? 0,
    counterexample,
    dead: counterexample ? normaliseAnswers(manifest.outputs, oracle.ask(counterexample)) : undefined,
    rewrite: counterexample && result.threw === undefined ? normaliseAnswers(manifest.outputs, naive(counterexample)) : undefined,
    diffs: result.diffs,
    threw: result.threw,
  };
}

/** The real séance: the naive rewrite against the capsule, on the demo seed. */
const seance = compare(oracle, naive, { seed: DEFAULT_SEED });

const withQuirks = (quirks: Quirk[]): CapsuleManifest => ({ ...manifest, quirks });

// --- the card (Requirement 3.1) ----------------------------------------------

test("the séance's divergence becomes one undecided card", () => {
  assert.equal(seance.ok, false, "the naive rewrite stopped diverging; this whole suite assumes it does");
  const card = verdictCard(manifest, asVerdict(seance));
  assert.ok(card, "the divergence produced no card");
  // The only ruling this code may compose. A person rules; the page asks.
  assert.equal(card.quirk.ruling, "undecided");
  assert.deepEqual(card.quirk.example, seance.counterexample);
  assert.equal(card.onLedger, undefined);
  assert.ok(card.key.length > 0);
});

test("the card says the order in plain language, naming every input the example sets", () => {
  const card = verdictCard(manifest, asVerdict(seance))!;
  // Every input the counterexample names, in the capsule's own order.
  assert.deepEqual(
    card.conditions.map((c) => c.name),
    manifest.inputs.filter((i) => i.name in (seance.counterexample ?? {})).map((i) => i.name),
  );
  // The capsule's descriptions, not its code names: "pumpkins ordered", not "quantity".
  const quantity = card.conditions.find((c) => c.name === "quantity")!;
  assert.equal(quantity.phrase, "pumpkins ordered");
  // A description with a trailing note is cut to its label.
  const tier = card.conditions.find((c) => c.name === "tier")!;
  assert.equal(tier.phrase, "customer tier");

  assert.ok(card.situation.startsWith("A case where "), card.situation);
  assert.ok(card.situation.endsWith("."), card.situation);
  for (const condition of card.conditions) {
    assert.ok(card.situation.includes(`${condition.phrase} is ${condition.value}`), card.situation);
  }
});

test("both answers on the card are the ones the comparer reported, formatted as the page formats answers", () => {
  const card = verdictCard(manifest, asVerdict(seance))!;
  assert.deepEqual(
    card.disagreements.map((d) => d.output),
    seance.diffs.map((d) => d.output),
  );
  for (const [i, disagreement] of card.disagreements.entries()) {
    const diff = seance.diffs[i];
    const spec = manifest.outputs.find((o) => o.name === diff.output)!;
    assert.equal(disagreement.cell, diff.cell);
    // The page's own formatter, not a second opinion written for the card.
    assert.equal(disagreement.dead, formatOutput(spec, diff.dead));
    assert.equal(disagreement.rewrite, formatOutput(spec, diff.replacement));
    assert.notEqual(disagreement.dead, disagreement.rewrite);
  }
  assert.equal(cardSubject(card), card.disagreements.map((d) => d.output).join(", "));
  assert.equal(CARD_QUESTION, "Which is right?");
});

test("a blank, a money value and a date read as a person would read them", () => {
  const [quantity, unitPrice, tier, orderDate] = manifest.inputs;
  assert.equal(describeInputValue(null, tier), "blank");
  assert.equal(describeInputValue("", tier), "blank");
  assert.equal(describeInputValue("gold", tier), "gold");
  // The capsule declares two decimals for money, so 7 reads as 7.00.
  assert.equal(describeInputValue(7, unitPrice), "7.00");
  assert.equal(describeInputValue(1, quantity), "1");
  assert.equal(describeInputValue(isoToSerial("2019-03-04"), orderDate), "2019-03-04");
});

test("agreement produces no card at all", () => {
  const agreed = compare(oracle, (inputs) => oracle.ask(inputs), { numRuns: 25, seed: DEFAULT_SEED });
  assert.equal(agreed.ok, true);
  assert.equal(verdictCard(manifest, asVerdict(agreed)), null);
});

test("a divergence already on the ledger is shown as that quirk rather than asked again", () => {
  const existing: Quirk = {
    id: "damage-credit-rounds-away-from-zero",
    summary: `damageCredit is wrong here (see ${seance.diffs[0].output})`,
    example: { ...seance.counterexample! },
    ruling: "reproduce",
    ruledBy: "the analyst",
  };
  const card = verdictCard(withQuirks([existing]), asVerdict(seance))!;
  assert.equal(card.onLedger, existing.id);
  assert.equal(card.quirk.id, existing.id);
  // Its ruling comes along, so the page can show it settled instead of open.
  assert.equal(card.quirk.ruling, "reproduce");
});

test("only the quirks nobody has ruled on arrive as cards", () => {
  const open: Quirk = { id: "open", summary: "orderTotal is odd", example: { quantity: 3 }, ruling: "undecided" };
  const settled: Quirk = { id: "settled", summary: "subtotal is odd", example: { quantity: 4 }, ruling: "fix" };
  assert.deepEqual(
    ledgerCards(withQuirks([open, settled])).map((c) => c.key),
    ["open"],
  );
  // The pumpkin capsule ships with an empty ledger: nothing to rule on until the séance.
  assert.deepEqual(ledgerCards(manifest), []);
});

// --- the requirement a ruling writes (Requirement 3.2) ------------------------

test("keeping the old behaviour writes an EARS requirement for the spreadsheet's answer", () => {
  const card = verdictCard(manifest, asVerdict(seance))!;
  const ears = earsRequirement(card, "reproduce");

  assert.ok(ears.startsWith("WHEN "), ears);
  assert.equal(ears.split(" THE SYSTEM SHALL ").length, 2, ears);
  assert.ok(ears.endsWith("."), ears);
  for (const condition of card.conditions) {
    assert.ok(ears.includes(`${condition.phrase} is ${condition.value}`), ears);
  }
  for (const disagreement of card.disagreements) {
    assert.ok(ears.includes(`${disagreement.output} ${disagreement.dead}`), ears);
  }
  assert.ok(ears.includes("as the spreadsheet did"), ears);
  // What the ruling does to the comparison, in the ledger's own terms.
  assert.ok(rulingNote("reproduce").includes("reproduce"));
  assert.ok(rulingNote("fix").includes("excluded"));
});

test("ruling for the rewrite writes a requirement that says it departs from the spreadsheet", () => {
  const card = verdictCard(manifest, asVerdict(seance))!;
  const ears = earsRequirement(card, "fix");

  assert.equal(ears.split(" THE SYSTEM SHALL ").length, 2, ears);
  for (const disagreement of card.disagreements) {
    assert.ok(ears.includes(`${disagreement.output} ${disagreement.rewrite}`), ears);
    // The old answer is still named: a deliberate departure records what it departs from.
    assert.ok(ears.includes(disagreement.dead), ears);
  }
  assert.ok(ears.includes("deliberately departing"), ears);
  assert.notEqual(ears, earsRequirement(card, "reproduce"));
});

test("a quirk with no example states no condition, so the requirement is unconditional", () => {
  const vague: Quirk = { id: "vague", summary: "orderTotal rounds halves away from zero", ruling: "undecided" };
  const [card] = ledgerCards(withQuirks([vague]));
  assert.deepEqual(card.conditions, []);
  assert.equal(card.situation, "Any order: the quirk records no example.");
  const ears = earsRequirement(card, "reproduce");
  assert.ok(ears.startsWith("THE SYSTEM SHALL "), ears);
  assert.ok(!ears.includes("WHEN"), ears);
  // With no run behind it, the quirk's own words are what the requirement quotes.
  assert.ok(ears.includes(vague.summary), ears);
  assert.ok(earsRequirement(card, "fix").includes("depart from the spreadsheet"), ears);
});

test("a rewrite that threw leaves only one honest ruling", () => {
  const thrown = { ...seance, threw: "Cannot read properties of null" } as CompareResult;
  const card = verdictCard(manifest, asVerdict(thrown))!;
  assert.equal(card.threw, "Cannot read properties of null");
  // "The rewrite is right" is not offered: a crash is not an answer.
  assert.deepEqual(decisionsFor(card), ["reproduce"]);
  assert.ok(earsRequirement(card, "reproduce").includes("rather than failing"));
});

// --- the property -------------------------------------------------------------

/** Values the capsule's own inputs accept, so a generated example is a real order. */
const exampleArbitrary = fc.record(
  {
    quantity: fc.integer({ min: 1, max: 5000 }),
    unitPrice: fc.integer({ min: 50, max: 4000 }).map((cents) => cents / 100),
    tier: fc.constantFrom<CellInput>("gold", "silver", null),
    orderDate: fc.date({ min: new Date("2019-01-01"), max: new Date("2024-10-31"), noInvalidDate: true })
      .map((d) => isoToSerial(d.toISOString().slice(0, 10))),
    returnedUnits: fc.integer({ min: 0, max: 50 }),
  },
  { requiredKeys: [] },
).map((partial) =>
  Object.fromEntries(Object.entries(partial).filter(([, value]) => value !== undefined)) as Record<string, CellInput>,
);

/** One or more outputs the two sides answered differently. */
const diffsArbitrary = fc
  .uniqueArray(fc.constantFrom(...manifest.outputs.filter((o) => o.type === "number").map((o) => o.name)), {
    minLength: 1,
    maxLength: 3,
  })
  .chain((names) =>
    fc.tuple(...names.map(() => fc.integer({ min: -500_000, max: 500_000 }).map((cents) => cents / 100))).map(
      (values): OutputDiff[] =>
        names.map((name, i) => ({
          output: name,
          cell: manifest.outputs.find((o) => o.name === name)!.cell,
          dead: values[i],
          // One cent apart: different answers, however the numbers landed.
          replacement: Number((values[i] + 0.01).toFixed(2)),
        })),
    ),
  );

test("Property: every ruling writes one EARS sentence naming the value that ruling chose", () => {
  fc.assert(
    fc.property(
      exampleArbitrary,
      diffsArbitrary,
      fc.constantFrom<Decision>("reproduce", "fix"),
      (example, diffs, decision) => {
        const quirk: Quirk = { id: "", summary: "generated", example, ruling: "undecided" };
        const card = cardFor(manifest, quirk, diffs);
        const ears = earsRequirement(card, decision);

        // One sentence, one obligation, on one line.
        assert.equal(ears.split(" THE SYSTEM SHALL ").length, 2, ears);
        assert.ok(!ears.includes("\n"), ears);
        assert.ok(ears.endsWith("."), ears);
        assert.ok(!ears.includes(".."), ears);
        // Ubiquitous form when the quirk sets no input, event-driven when it does.
        assert.equal(ears.startsWith("WHEN "), card.conditions.length > 0);
        if (card.conditions.length === 0) assert.ok(ears.startsWith("THE SYSTEM SHALL "), ears);

        // Every condition is stated, and no input the example left out is invented.
        assert.equal(card.conditions.length, Object.keys(example).length);
        for (const condition of card.conditions) {
          assert.ok(ears.includes(`${condition.phrase} is ${condition.value}`), ears);
        }

        // The obligation names the chosen side's answer for every output in question.
        const obligation = ears.split(" THE SYSTEM SHALL ")[1] ?? ears;
        for (const disagreement of card.disagreements) {
          const chosen = decision === "reproduce" ? disagreement.dead : disagreement.rewrite;
          assert.ok(obligation.includes(`${disagreement.output} ${chosen}`), `${decision}: ${ears}`);
        }
      },
    ),
    { numRuns: 200, seed: DEFAULT_SEED },
  );
});
