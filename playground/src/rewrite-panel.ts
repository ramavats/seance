/**
 * The first act: the rewrite, and the tests its author trusted.
 *
 * The code on trial is `examples/naive-impl.ts`, imported unchanged: the same
 * rewrite `npm run naive` tests in the terminal. This panel tells how it came
 * to exist and runs its two hand-picked unit tests live against the capsule,
 * both passing (Requirement 2.1). That is the state the demo starts in: a
 * rewrite with a green test suite and a lie in it.
 *
 * The rewrite's answers to the order in the form are drawn in column C of the
 * sheet further down, by `rewriteRows`, so the two systems can be read across
 * one row rather than across two panels.
 */
import type { CellInput } from "../../src/core/capsule.js";
import type { Oracle } from "../../src/core/oracle.js";
import type { ReplacementValue } from "../../src/diff/compare.js";
import { runHandPickedCases, naive } from "../../examples/naive-cases.js";
import { answerRows, describeInputs, normaliseAnswers, type AnswerRow } from "./compare-view.js";

export function mountRewrite(host: HTMLElement, oracle: Oracle): void {
  const { manifest } = oracle;
  host.replaceChildren();

  const story = document.createElement("div");
  story.className = "act-head";

  const heading = document.createElement("h2");
  heading.id = "rewrite-title";
  heading.textContent = "The rewrite";

  const provenance = document.createElement("p");
  provenance.className = "standfirst";
  provenance.textContent =
    `${manifest.description}${manifest.diedOn ? ` Switched off on ${longDate(manifest.diedOn)}.` : ""} ` +
    "A developer rewrote it from memory, as code with unit tests.";

  story.append(heading, provenance);
  host.append(story, unitTestSection(oracle));
}

/**
 * Both systems' answers to one order, row by row: what column B and column C
 * of the sheet show. The dead system is never marked wrong here: it is the
 * specification, and the rewrite is the one on trial.
 */
export function rewriteRows(oracle: Oracle, inputs: Record<string, CellInput>): AnswerRow[] {
  const { outputs } = oracle.manifest;
  const dead = normaliseAnswers(outputs, oracle.ask(inputs));
  const rewrite = normaliseAnswers(outputs, answerOrThrow(inputs));
  return answerRows(outputs, dead, rewrite);
}

/**
 * The rewrite may throw on an input the dead system accepted. That is an
 * answer too: no answers at all, which shows as every output blank and
 * disagreeing, rather than as a page that stops updating.
 */
function answerOrThrow(inputs: Record<string, CellInput>): Record<string, ReplacementValue> {
  try {
    return naive(inputs);
  } catch {
    return {};
  }
}

/** The two unit tests, run against the capsule now rather than quoted from a log. */
function unitTestSection(oracle: Oracle): HTMLElement {
  const results = runHandPickedCases(oracle);
  const passed = results.filter((r) => r.passed).length;

  const section = document.createElement("section");
  section.className = "unit-tests";
  section.setAttribute("aria-label", "The rewrite's unit tests");

  const list = document.createElement("ul");
  list.className = "test-list";
  for (const result of results) {
    const item = document.createElement("li");
    item.className = result.passed ? "test pass" : "test fail";

    // The word carries the meaning; the glyph is decorative and hidden from
    // screen readers, so the line is not read as "check mark pass".
    const verdict = document.createElement("span");
    verdict.className = "verdict";
    const glyph = document.createElement("span");
    glyph.className = "glyph";
    glyph.setAttribute("aria-hidden", "true");
    glyph.textContent = result.passed ? "✓" : "✗";
    verdict.append(glyph, document.createTextNode(result.passed ? "Pass" : "Fail"));

    const name = document.createElement("span");
    name.className = "test-name";
    name.textContent = capitalise(result.name);

    const inputs = document.createElement("span");
    inputs.className = "test-inputs";
    inputs.textContent = describeInputs(result.inputs);

    item.append(verdict, name, inputs);
    if (!result.passed) {
      const why = document.createElement("span");
      why.className = "test-inputs error";
      why.textContent = result.diffs
        .map((d) => `${d.output}: dead system ${String(d.dead)}, rewrite ${String(d.replacement)}`)
        .join("; ");
      item.append(why);
    }
    list.append(item);
  }

  const summary = document.createElement("p");
  summary.className = "test-summary";
  summary.textContent =
    passed === results.length
      ? `${passed} of ${results.length} tests pass. As far as its author can tell, the rewrite is done.`
      : `${passed} of ${results.length} tests pass.`;

  section.append(list, summary);
  return section;
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** 2024-11-01 as "1 November 2024": a date in a sentence, not in a cell. */
function longDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const month = new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-GB", { month: "long", timeZone: "UTC" });
  return `${d} ${month} ${y}`;
}
