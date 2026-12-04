/**
 * The playground: the dead system, answering questions in a browser tab.
 *
 * The pumpkin pricing spreadsheet was deleted. This page fetches its capsule,
 * wakes the oracle and tells the story in the order it happened:
 *
 * 1. The rewrite, and its two unit tests passing (Requirement 2.1).
 * 2. The séance: a differential run in a Web Worker that finds the order where
 *    the rewrite and the spreadsheet part company (Requirement 2.2), with the
 *    two disagreeing figures set large under the cell's own formula.
 * 3. The ruling: the disagreement is not a bug yet, so it lands on a card that
 *    asks a person which side is right, and writes their answer down as an
 *    EARS requirement (Requirements 3.1, 3.2).
 * 4. The sheet itself, for anyone who wants to ask it something: the workbook's
 *    own rows and labels, its inputs editable in column B, recalculated on every
 *    keystroke (Requirements 1.1, 1.2), and the rewrite's answer to the same
 *    order beside each one in column C.
 *
 * Nothing here calls a model. The whole page is the capsule plus the formula
 * engine, which is why it gives the same answers in January as it does today.
 */
import "@fontsource-variable/fraunces/full.css";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "./style.css";
import type { CellInput } from "../../src/core/capsule.js";
import type { Oracle } from "../../src/core/oracle.js";
import { summon } from "./capsule-client.js";
import { coerceFieldValue, toFieldValue, toFormField, type FormField } from "./fields.js";
import { mountRewrite, rewriteRows } from "./rewrite-panel.js";
import { mountRulings } from "./rulings-panel.js";
import { mountSeance } from "./seance-panel.js";

const CAPSULE_ID = "pumpkin-pricing";

/** Requirement 1.2. Over this, the answer stopped feeling live. */
const LIVE_BUDGET_MS = 100;

const sheetHost = must<HTMLElement>("#dead");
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
    sheetHost.removeAttribute("aria-busy");
    mountRewrite(rewritePanel, oracle);
    const rulings = mountRulings(rulingsPanel, oracle.manifest);
    // The séance says the two disagree; the cards ask a person who is right.
    const seance = mountSeance(seancePanel, oracle, (verdict) => rulings.show(verdict));
    // The hero's button is the same séance, not a second one: it holds the run
    // and takes the reader (and the keyboard) to where the answer will appear.
    heroButton.addEventListener("click", () => {
      seance.hold();
      seancePanel.scrollIntoView({ block: "start" });
      // Focus follows the scroll, so Tab continues from the result rather than
      // from the hero. preventScroll, because scrollIntoView already did it,
      // and it is the one that honours scroll-behavior.
      seancePanel.focus({ preventScroll: true });
    });
    renderSheet(oracle);
  } catch (err) {
    sheetHost.removeAttribute("aria-busy");
    statusLine.textContent = `The capsule would not open: ${err instanceof Error ? err.message : String(err)}`;
    statusLine.classList.add("error");
    // Nothing to summon, so the hero's button says so rather than doing nothing.
    heroButton.setAttribute("aria-disabled", "true");
    heroButton.textContent = "The capsule would not open";
  }
}

/**
 * The workbook as it was: its own row numbers, its own column A labels, its
 * inputs in column B as live controls and its outputs in column B as the
 * spreadsheet's answers. Column C never existed in the original; it is the
 * rewrite, answering beside it.
 */
function renderSheet(oracle: Oracle): void {
  const { manifest } = oracle;
  const inputsByRow = new Map(manifest.inputs.map((input) => [rowOf(input.cell), input]));
  const outputsByRow = new Map(manifest.outputs.map((output) => [rowOf(output.cell), output]));
  const lastRow = Math.max(...inputsByRow.keys(), ...outputsByRow.keys());
  const saved = oracle.savedInputs();

  // The formulas never change, so they are read once.
  const formulas = new Map(manifest.outputs.map((output) => [output.cell, oracle.explain(output.cell).formula ?? ""]));

  const bar = document.createElement("div");
  bar.className = "formula-bar";
  const nameBox = document.createElement("span");
  nameBox.className = "name-box";
  const fx = document.createElement("span");
  fx.className = "fx";
  fx.setAttribute("aria-hidden", "true");
  fx.textContent = "fx";
  const formulaText = document.createElement("code");
  formulaText.className = "formula";
  bar.append(nameBox, fx, formulaText);
  // Polite: it changes as the reader moves through the rows.
  bar.setAttribute("aria-live", "polite");

  const table = document.createElement("table");
  table.className = "sheet";
  const caption = document.createElement("caption");
  caption.className = "visually-hidden";
  caption.textContent = `${manifest.title}: the spreadsheet's answers in column B, the rewrite's in column C`;
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  const corner = document.createElement("td");
  corner.className = "corner";
  headRow.append(
    corner,
    columnHead("A", ""),
    columnHead("B", "The spreadsheet"),
    columnHead("C", "The rewrite"),
  );
  head.append(headRow);
  const body = document.createElement("tbody");

  const form = document.createElement("form");
  form.className = "sheet-form";
  // Nothing to submit to: every change is already answered.
  form.addEventListener("submit", (e) => e.preventDefault());

  const controls = new Map<string, HTMLInputElement | HTMLSelectElement>();
  const deadCells = new Map<string, HTMLElement>();
  const rewriteCells = new Map<string, HTMLElement>();

  const show = (cell: string, text: string): void => {
    nameBox.textContent = cell;
    formulaText.textContent = text;
  };

  for (let r = 1; r <= lastRow; r++) {
    const tr = document.createElement("tr");
    const rowNumber = document.createElement("td");
    rowNumber.className = "rownum";
    rowNumber.setAttribute("aria-hidden", "true");
    rowNumber.textContent = String(r);
    tr.append(rowNumber);

    const label = labelText(oracle, `A${r}`);
    const input = inputsByRow.get(r);
    const output = outputsByRow.get(r);

    if (input) {
      const field = toFormField(input);
      const control = createControl(field);
      control.id = `field-${input.name}`;
      control.name = input.name;
      setControlValue(control, field, toFieldValue(input, saved[input.name] ?? null));
      controls.set(input.name, control);

      const th = document.createElement("th");
      th.scope = "row";
      const labelEl = document.createElement("label");
      labelEl.htmlFor = control.id;
      labelEl.textContent = label || field.label;
      th.append(labelEl);

      const b = document.createElement("td");
      b.className = "cell-input";
      b.append(control);
      const c = document.createElement("td");
      c.className = "cell-na";
      tr.className = "row-input";
      tr.append(th, b, c);
      control.addEventListener("focus", () => show(input.cell, control.value || "(blank)"));
      control.addEventListener("input", () => show(input.cell, control.value || "(blank)"));
    } else if (output) {
      const th = document.createElement("th");
      th.scope = "row";
      th.textContent = label || output.name;
      const b = document.createElement("td");
      b.className = "cell-dead";
      const c = document.createElement("td");
      c.className = "cell-rewrite";
      deadCells.set(output.name, b);
      rewriteCells.set(output.name, c);
      tr.className = "row-output";
      // A row can be stepped onto to read its formula in the bar, as in Excel.
      tr.tabIndex = 0;
      tr.dataset.cell = output.cell;
      const reveal = (): void => show(output.cell, formulas.get(output.cell) ?? "");
      tr.addEventListener("focus", reveal);
      tr.addEventListener("pointerenter", reveal);
      tr.append(th, b, c);
    } else {
      // A row of the workbook that is neither: its title, a gap, a heading.
      const a = document.createElement("td");
      a.className = r === 1 ? "cell-title" : "cell-text";
      a.textContent = label;
      // The title overflows across the row, the way a long label does in Excel.
      if (r === 1) a.colSpan = 3;
      tr.append(a);
      if (r !== 1) tr.append(document.createElement("td"), document.createElement("td"));
      tr.className = label ? "row-text" : "row-gap";
    }
    body.append(tr);
  }
  table.append(caption, head, body);

  const latency = document.createElement("p");
  latency.className = "latency";
  latency.setAttribute("aria-live", "polite");

  const frame = document.createElement("div");
  frame.className = "sheet-frame";
  const scroller = document.createElement("div");
  scroller.className = "sheet-scroll";
  scroller.append(table);
  frame.append(bar, scroller);
  // The form wraps the whole sheet, so every control's input event reaches it.
  form.append(frame);
  sheetHost.append(form, latency);

  const recalculate = (): void => {
    const inputs: Record<string, CellInput> = {};
    for (const input of manifest.inputs) {
      inputs[input.name] = coerceFieldValue(input, readControl(controls.get(input.name)!));
    }
    // Timed around the oracle alone: Requirement 1.2 is about how fast the dead
    // system answers, not about how long the page takes to draw the rewrite.
    const started = performance.now();
    oracle.ask(inputs);
    const elapsed = performance.now() - started;

    let disagreements = 0;
    for (const row of rewriteRows(oracle, inputs)) {
      deadCells.get(row.output)!.textContent = row.dead;
      const c = rewriteCells.get(row.output)!;
      c.replaceChildren(document.createTextNode(row.rewrite));
      c.classList.toggle("disagrees", !row.agrees);
      if (!row.agrees) {
        disagreements++;
        // Said in words as well as in colour, so it survives greyscale and a screen reader.
        const mark = document.createElement("span");
        mark.className = "disagrees-mark";
        mark.textContent = "disagrees";
        c.append(mark);
      }
    }
    latency.textContent =
      `The spreadsheet answered in ${elapsed.toFixed(1)} ms. ` +
      (disagreements === 0
        ? "The rewrite agrees on every row for this order."
        : `The rewrite disagrees on ${disagreements} ${disagreements === 1 ? "row" : "rows"} for this order.`);
    latency.classList.toggle("over-budget", elapsed > LIVE_BUDGET_MS);
  };

  // `input` rather than `change`, so a typed digit is answered before focus moves.
  form.addEventListener("input", recalculate);
  recalculate();

  // Open on the order total, the figure a business owner would look at first.
  const total = manifest.outputs.find((o) => o.name === "orderTotal") ?? manifest.outputs[0];
  if (total) show(total.cell, formulas.get(total.cell) ?? "");
}

function columnHead(letter: string, name: string): HTMLElement {
  const th = document.createElement("th");
  th.scope = "col";
  const l = document.createElement("span");
  l.className = "col-letter";
  l.textContent = letter;
  th.append(l);
  if (name) {
    const n = document.createElement("span");
    n.className = "col-name";
    n.textContent = name;
    th.append(n);
  } else {
    th.className = "col-a";
  }
  return th;
}

/** What the workbook itself wrote in a label cell, or "" for an empty one. */
function labelText(oracle: Oracle, cell: string): string {
  const value = oracle.explain(cell).value;
  return value === null || typeof value === "object" ? "" : String(value);
}

function rowOf(cell: string): number {
  return Number(cell.replace(/^[A-Z]+/, ""));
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
  if (field.description) input.title = field.description;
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

