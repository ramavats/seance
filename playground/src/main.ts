/**
 * The playground: the dead system, answering questions in a browser tab.
 *
 * The pumpkin pricing spreadsheet was deleted. This page fetches its capsule,
 * wakes the oracle and shows the spreadsheet's declared inputs as a form with
 * its outputs beside them, recalculated on every keystroke (Requirement 1.1).
 * The oracle runs synchronously in the page, so an answer lands in the same
 * frame as the keystroke rather than after a round trip (Requirement 1.2); the
 * measured time is shown so that claim can be checked rather than believed.
 *
 * The page leads with the result, not the controls. The hero's one button holds
 * the séance — a differential run in a Web Worker that finds the input where
 * the rewrite and the spreadsheet part company (Requirement 2.2) — and the form
 * below it, beside the rewrite answering the same questions with its own code
 * and passing its own unit tests (Requirement 2.1), is there for anyone who
 * wants to ask something of their own. What the run finds is not a bug yet, so it ends
 * up on a ruling card: the order in plain words, both answers, and the question
 * left open until a person answers it (Requirement 3.1). Their answer is
 * written out as a spec requirement in EARS form (Requirement 3.2).
 *
 * Nothing here calls a model. The whole page is the capsule plus the formula
 * engine, which is why it gives the same answers in January as it does today —
 * the EARS text included, since it is composed from the capsule's own data.
 */
import "./style.css";
import type { CellInput } from "../../src/core/capsule.js";
import type { Oracle } from "../../src/core/oracle.js";
import { summon } from "./capsule-client.js";
import { coerceFieldValue, toFieldValue, toFormField, type FormField } from "./fields.js";
import { formatOutput } from "./format.js";
import { mountRewrite, type RewritePanel } from "./rewrite-panel.js";
import { mountRulings } from "./rulings-panel.js";
import { mountSeance } from "./seance-panel.js";

const CAPSULE_ID = "pumpkin-pricing";

/** Requirement 1.2. Over this, the answer stopped feeling live. */
const LIVE_BUDGET_MS = 100;

const panel = must<HTMLElement>("#dead");
const statusLine = must<HTMLElement>("#dead-status");
const rewritePanel = must<HTMLElement>("#rewrite");
const seancePanel = must<HTMLElement>("#seance");
const rulingsPanel = must<HTMLElement>("#rulings");
const heroButton = must<HTMLButtonElement>("#hold-seance");

void boot();

async function boot(): Promise<void> {
  try {
    const oracle = await summon(CAPSULE_ID);
    statusLine.remove();
    panel.removeAttribute("aria-busy");
    const rewrite = mountRewrite(rewritePanel, oracle);
    const rulings = mountRulings(rulingsPanel, oracle.manifest);
    // The séance says the two disagree; the cards ask a person who is right.
    const seance = mountSeance(seancePanel, oracle, (verdict) => rulings.show(verdict));
    // The hero's button is the same séance, not a second one: it holds the run
    // and takes the reader (and the keyboard) to where the answer will appear.
    heroButton.addEventListener("click", () => {
      seance.hold();
      seancePanel.scrollIntoView({ block: "start" });
      // Focus follows the scroll, so Tab continues from the result rather than
      // from the hero. preventScroll, because scrollIntoView already did it —
      // and it is the one that honours scroll-behavior.
      seancePanel.focus({ preventScroll: true });
    });
    render(oracle, rewrite);
  } catch (err) {
    panel.removeAttribute("aria-busy");
    statusLine.textContent = `The capsule would not open: ${err instanceof Error ? err.message : String(err)}`;
    statusLine.classList.add("error");
    // Nothing to summon, so the hero's button says so rather than doing nothing.
    heroButton.setAttribute("aria-disabled", "true");
    heroButton.textContent = "The capsule would not open";
  }
}

function render(oracle: Oracle, rewrite: RewritePanel): void {
  const { manifest } = oracle;

  const heading = document.createElement("h2");
  heading.textContent = manifest.title;
  const provenance = document.createElement("p");
  provenance.className = "provenance";
  provenance.textContent = manifest.diedOn
    ? `${manifest.description} Switched off ${manifest.diedOn}.`
    : manifest.description;

  const form = document.createElement("form");
  form.className = "inputs";
  // Nothing to submit to: every change is already answered.
  form.addEventListener("submit", (e) => e.preventDefault());

  /** The live controls, so a recalculation can read them all without touching the DOM by name. */
  const controls = new Map<string, HTMLInputElement | HTMLSelectElement>();
  // The workbook's own last saved inputs: the state the spreadsheet died in.
  const saved = oracle.savedInputs();

  for (const input of manifest.inputs) {
    const field = toFormField(input);
    const control = createControl(field);
    control.id = `field-${input.name}`;
    control.name = input.name;
    setControlValue(control, field, toFieldValue(input, saved[input.name] ?? null));
    controls.set(input.name, control);
    form.append(fieldRow(field, control, input.cell));
  }

  const answers = document.createElement("dl");
  answers.className = "answers";
  const answerCells = new Map<string, HTMLElement>();
  for (const output of manifest.outputs) {
    const { row, value } = answerRow(output.name, output.cell);
    answerCells.set(output.name, value);
    answers.append(...row);
  }

  const latency = document.createElement("p");
  latency.className = "latency";
  latency.setAttribute("aria-live", "polite");

  const answersSection = document.createElement("section");
  answersSection.className = "answers-panel";
  const answersHeading = document.createElement("h3");
  answersHeading.textContent = "What it answered";
  answersSection.append(answersHeading, answers, latency);

  panel.append(heading, provenance, form, answersSection);

  const recalculate = (): void => {
    const inputs: Record<string, CellInput> = {};
    for (const input of manifest.inputs) {
      const control = controls.get(input.name)!;
      inputs[input.name] = coerceFieldValue(input, readControl(control));
    }
    const started = performance.now();
    const result = oracle.ask(inputs);
    const elapsed = performance.now() - started;

    for (const output of manifest.outputs) {
      answerCells.get(output.name)!.textContent = formatOutput(output, result[output.name]);
    }
    // Timed around the oracle alone: Requirement 1.2 is about how fast the dead
    // system answers, not about how long the page takes to draw the rewrite.
    latency.textContent = `answered in ${elapsed.toFixed(1)} ms`;
    latency.classList.toggle("over-budget", elapsed > LIVE_BUDGET_MS);

    rewrite.update(inputs);
  };

  // `input` rather than `change`, so a typed digit is answered before focus moves.
  form.addEventListener("input", recalculate);
  recalculate();
}

/** One labelled control, with the capsule's own description and the cell it came from. */
function fieldRow(field: FormField, control: HTMLElement, cell: string): HTMLElement {
  const row = document.createElement("div");
  row.className = "field";

  const label = document.createElement("label");
  label.htmlFor = `field-${field.name}`;
  label.textContent = field.label;

  const address = document.createElement("span");
  address.className = "cell";
  address.textContent = cell;

  row.append(label, control, address);

  if (field.description) {
    const hint = document.createElement("p");
    hint.className = "hint";
    hint.id = `hint-${field.name}`;
    hint.textContent = field.description;
    control.setAttribute("aria-describedby", hint.id);
    row.append(hint);
  }
  return row;
}

function answerRow(name: string, cell: string): { row: HTMLElement[]; value: HTMLElement } {
  const term = document.createElement("dt");
  term.textContent = name;
  const address = document.createElement("span");
  address.className = "cell";
  address.textContent = cell;
  term.append(address);

  const value = document.createElement("dd");
  value.className = "answer";
  return { row: [term, value], value };
}

function createControl(field: FormField): HTMLInputElement | HTMLSelectElement {
  if (field.control === "select") {
    const select = document.createElement("select");
    // Blank is a value the dead system accepted, so it is offered, not omitted.
    if (field.allowBlank) select.append(makeOption("", "(blank)"));
    for (const option of field.options ?? []) select.append(makeOption(option, option));
    return select;
  }
  const input = document.createElement("input");
  input.type = field.control === "checkbox" ? "checkbox" : field.control;
  if (field.control !== "checkbox") {
    if (field.min !== undefined) input.min = field.min;
    if (field.max !== undefined) input.max = field.max;
    if (field.step !== undefined) input.step = field.step;
  }
  return input;
}

function makeOption(value: string, label: string): HTMLOptionElement {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = label;
  return option;
}

function setControlValue(control: HTMLInputElement | HTMLSelectElement, field: FormField, value: string): void {
  if (field.control === "checkbox" && control instanceof HTMLInputElement) control.checked = value === "true";
  else control.value = value;
}

function readControl(control: HTMLInputElement | HTMLSelectElement): string {
  if (control instanceof HTMLInputElement && control.type === "checkbox") return String(control.checked);
  return control.value;
}

function must<T extends Element>(selector: string): T {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`The page is missing ${selector}`);
  return el;
}
