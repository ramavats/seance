/**
 * The rewrite's panel: what the replacement answers, and the tests its author
 * trusted.
 *
 * The code behind this panel is `examples/naive-impl.ts`, imported unchanged —
 * the same rewrite `npm run naive` tests in the terminal. It answers the same
 * questions as the dead system on the left, so the two columns can be read
 * across. Below its answers are its two hand-picked unit tests, run live
 * against the capsule, both passing (Requirement 2.1). That is the state the
 * demo starts in: a rewrite with a green test suite and a lie in it.
 */
import type { CapsuleOutput, CellInput } from "../../src/core/capsule.js";
import type { Oracle } from "../../src/core/oracle.js";
import type { ReplacementValue } from "../../src/diff/compare.js";
import { runHandPickedCases, naive } from "../../examples/naive-cases.js";
import { answerRows, describeInputs, normaliseAnswers } from "./compare-view.js";

export interface RewritePanel {
  /** Answer the inputs currently in the form. Called on every keystroke. */
  update(inputs: Record<string, CellInput>): void;
}

export function mountRewrite(host: HTMLElement, oracle: Oracle): RewritePanel {
  const { outputs } = oracle.manifest;
  host.replaceChildren();

  const heading = document.createElement("h2");
  heading.id = "rewrite-title";
  heading.textContent = "The rewrite";

  const provenance = document.createElement("p");
  provenance.className = "provenance";
  provenance.textContent =
    "Written from memory, after the spreadsheet was deleted. It answers the same questions.";

  const answers = document.createElement("dl");
  answers.className = "answers";
  const cells = new Map<string, { value: HTMLElement; row: HTMLElement }>();
  for (const output of outputs) {
    const { term, value } = answerRow(output);
    cells.set(output.name, { value, row: term });
    answers.append(term, value);
  }

  const answersSection = document.createElement("section");
  answersSection.className = "answers-panel";
  const answersHeading = document.createElement("h3");
  answersHeading.textContent = "What it answers";
  answersSection.append(answersHeading, answers);

  host.append(heading, provenance, answersSection, unitTestSection(oracle));

  return {
    update(inputs) {
      const dead = normaliseAnswers(outputs, oracle.ask(inputs));
      const rewrite = normaliseAnswers(outputs, answerOrThrow(inputs));
      for (const row of answerRows(outputs, dead, rewrite)) {
        const target = cells.get(row.output)!;
        target.value.textContent = row.rewrite;
        // Marked on the rewrite's side, because the dead system is never wrong here:
        // it is the specification, and this column is the one on trial.
        target.value.classList.toggle("disagrees", !row.agrees);
        target.row.classList.toggle("disagrees", !row.agrees);
      }
    },
  };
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

function answerRow(output: CapsuleOutput): { term: HTMLElement; value: HTMLElement } {
  const term = document.createElement("dt");
  term.textContent = output.name;
  const address = document.createElement("span");
  address.className = "cell";
  address.textContent = output.cell;
  term.append(address);

  const value = document.createElement("dd");
  value.className = "answer";
  return { term, value };
}

/** The two unit tests, run against the capsule now rather than quoted from a log. */
function unitTestSection(oracle: Oracle): HTMLElement {
  const results = runHandPickedCases(oracle);
  const passed = results.filter((r) => r.passed).length;

  const section = document.createElement("section");
  section.className = "unit-tests";

  const heading = document.createElement("h3");
  heading.textContent = "Its unit tests";
  section.append(heading);

  const list = document.createElement("ul");
  list.className = "test-list";
  for (const result of results) {
    const item = document.createElement("li");
    item.className = result.passed ? "test pass" : "test fail";

    // The word carries the meaning; the glyph is decorative and hidden from
    // screen readers, so the line is not read as "check mark pass".
    const glyph = document.createElement("span");
    glyph.setAttribute("aria-hidden", "true");
    glyph.textContent = result.passed ? "✓" : "✗";
    const verdict = document.createElement("span");
    verdict.className = "verdict";
    verdict.append(glyph, document.createTextNode(result.passed ? " pass" : " fail"));

    const name = document.createElement("span");
    name.className = "test-name";
    name.textContent = result.name;

    const inputs = document.createElement("p");
    inputs.className = "hint";
    inputs.textContent = describeInputs(result.inputs);

    item.append(verdict, name, inputs);
    if (!result.passed) {
      const why = document.createElement("p");
      why.className = "hint error";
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
      ? `${passed} of ${results.length} passing. Nothing left to do, as far as its author could tell.`
      : `${passed} of ${results.length} passing.`;

  section.append(list, summary);
  return section;
}
