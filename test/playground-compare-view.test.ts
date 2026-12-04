/**
 * The side-by-side view's row builder, and the progress events the séance is
 * drawn from. Both are plain functions, so the part of the playground that
 * decides what a disagreement is can be tested without a browser.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { CapsuleOutput } from "../src/core/capsule.js";
import { isoToSerial } from "../src/core/oracle.js";
import { openCapsule } from "../src/core/load.js";
import { compare, DEFAULT_SEED, type CompareEvent } from "../src/diff/compare.js";
import { naive } from "../examples/naive-cases.js";
import { answerRows, describeInputs, normaliseAnswers } from "../playground/src/compare-view.js";
import { shouldReport } from "../playground/src/seance-protocol.js";

const outputs: CapsuleOutput[] = [
  { name: "total", cell: "B14", type: "number" },
  { name: "nearly", cell: "B15", type: "number", tolerance: 0.01 },
  { name: "due", cell: "B16", type: "date" },
];

test("a row is produced for every declared output, in the capsule's order", () => {
  const rows = answerRows(outputs, { total: 1, nearly: 1, due: "2020-01-31" }, { total: 1, nearly: 1, due: "2020-01-31" });
  assert.deepEqual(rows.map((r) => r.output), ["total", "nearly", "due"]);
  assert.deepEqual(rows.map((r) => r.cell), ["B14", "B15", "B16"]);
  assert.ok(rows.every((r) => r.agrees));
});

test("a row disagrees exactly when the differential test would call it a divergence", () => {
  const rows = answerRows(
    outputs,
    { total: 10, nearly: 10, due: "2020-01-31" },
    { total: 10.01, nearly: 10.005, due: "2020-01-31" },
  );
  // Exact output: a penny apart is a divergence. Toleranced output: it is not.
  assert.deepEqual(
    rows.filter((r) => !r.agrees).map((r) => r.output),
    ["total"],
  );
});

test("a date answered as a serial number reads as the same date as one answered in ISO", () => {
  const dead = normaliseAnswers(outputs, { total: 1, nearly: 1, due: isoToSerial("2020-02-29") });
  const rewrite = normaliseAnswers(outputs, { total: 1, nearly: 1, due: new Date("2020-02-29T00:00:00Z") });
  const [, , due] = answerRows(outputs, dead, rewrite);
  assert.equal(due.dead, "2020-02-29");
  assert.equal(due.rewrite, "2020-02-29");
  assert.ok(due.agrees);
});

test("a missing answer is shown as blank rather than as nothing", () => {
  const [total] = answerRows(outputs, { total: 5, nearly: 5, due: "2020-01-31" }, {});
  assert.equal(total.rewrite, "(blank)");
  assert.ok(!total.agrees);
});

test("inputs are described with blanks named, so a blank tier is visible", () => {
  assert.equal(describeInputs({ quantity: 1, tier: null }), "quantity=1  tier=(blank)");
});

test("progress sampling reports the first order and then every 25th", () => {
  assert.ok(shouldReport(1));
  assert.ok(shouldReport(25));
  assert.ok(!shouldReport(2));
  assert.ok(!shouldReport(24));
});

test("a watched comparison reports runs, then the divergence, then shrinking, and answers as the silent one", () => {
  const dead = openCapsule("capsules/pumpkin-pricing");
  const events: CompareEvent[] = [];
  const watched = compare(dead, naive, { seed: DEFAULT_SEED, onEvent: (e) => events.push(e) });
  const silent = compare(dead, naive, { seed: DEFAULT_SEED });

  // Watching changes nothing about the run.
  assert.equal(watched.ok, silent.ok);
  assert.deepEqual(watched.counterexample, silent.counterexample);
  assert.equal(watched.runs, silent.runs);

  const divergedAt = events.findIndex((e) => e.phase === "diverged");
  assert.ok(divergedAt >= 0, "the divergence was never announced");
  assert.equal(events.filter((e) => e.phase === "diverged").length, 1, "announced more than once");
  // Every plain run comes before the divergence, every shrink after it.
  assert.ok(events.slice(0, divergedAt).every((e) => e.phase === "run"));
  assert.ok(events.slice(divergedAt + 1).every((e) => e.phase === "shrink"));

  // The run number the divergence is announced at is the one shown on screen.
  const announcement = events[divergedAt];
  assert.equal(announcement.phase === "diverged" && announcement.runs, watched.runs);

  // Shrink steps are numbered from one, and the last one is the counterexample
  // the run settles on: what the page shows as the minimal order.
  const shrinks = events.flatMap((e) => (e.phase === "shrink" ? [e] : []));
  assert.deepEqual(
    shrinks.map((s) => s.shrinks),
    shrinks.map((_, i) => i + 1),
  );
  if (shrinks.length > 0) {
    assert.deepEqual(shrinks[shrinks.length - 1].inputs, watched.counterexample);
  }
});
