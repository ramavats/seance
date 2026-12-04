/**
 * The séance itself: ask the dead system every question it ever accepted, and
 * see where the rewrite's answers differ (Requirement 2.2).
 *
 * Pressing the button hands the run to a Web Worker and renders what comes
 * back. While it runs, the frame counts the orders asked. When the two systems
 * disagree, the frame shows the cell they disagree on, with the spreadsheet's
 * own formula above it and the two answers set large: the sentence a person
 * repeats afterwards. The smallest disagreeing order follows in plain words,
 * and the evidence (every answer for that order, and how the order was shrunk)
 * sits in two disclosures below, for anyone who wants to check. The seed is
 * fixed at 42 and shown, because a counterexample nobody can reproduce is an
 * anecdote.
 */
import type { CapsuleInput, CapsuleManifest, CellInput } from "../../src/core/capsule.js";
import type { Oracle } from "../../src/core/oracle.js";
import { DEFAULT_NUM_RUNS, DEFAULT_SEED } from "../../src/diff/compare.js";
import { answerRows, describeInputs } from "./compare-view.js";
import { humanLabel, inputLabel, toFieldValue } from "./fields.js";
import { BLANK_DISPLAY } from "./format.js";
import { revealFor, type Reveal } from "./reveal.js";
import type { SeanceMessage, SeanceVerdict, StartSeance } from "./seance-protocol.js";

/** How many shrinking steps stay on screen. The last one is the minimal input. */
const SHRINK_LOG_LIMIT = 6;

/**
 * What the run found, handed on once it is over.
 *
 * The séance answers "do they disagree?"; it is not entitled to answer "who is
 * right?". So the verdict is passed to the ruling cards, which ask a person.
 */
export type VerdictListener = (verdict: SeanceVerdict) => void;

export interface SeancePanel {
  /** Hold the séance, as if its own button had been pressed. */
  hold(): void;
}

export function mountSeance(host: HTMLElement, oracle: Oracle, onVerdict?: VerdictListener): SeancePanel {
  const { manifest } = oracle;
  host.replaceChildren();

  const head = document.createElement("div");
  head.className = "act-head";
  const heading = document.createElement("h2");
  heading.id = "seance-title";
  heading.textContent = "The séance";
  const explainer = document.createElement("p");
  explainer.className = "standfirst";
  explainer.textContent =
    "Make up orders the spreadsheet would have accepted, ask both systems each one, and stop at the first answer " +
    `they disagree on. Up to ${DEFAULT_NUM_RUNS.toLocaleString("en")} orders, seed ${DEFAULT_SEED}, so anyone gets the same result.`;
  head.append(heading, explainer);

  const button = document.createElement("button");
  button.type = "button";
  button.className = "summon";
  button.textContent = "Hold the séance";

  const status = document.createElement("p");
  status.className = "seance-status";
  // polite, not assertive: the counter updates often and must not interrupt.
  status.setAttribute("aria-live", "polite");
  status.textContent = "Not held yet.";

  const controls = document.createElement("div");
  controls.className = "seance-controls";
  controls.append(button, status);

  // The frame: the ticking count while it runs, the disagreement when it ends.
  const frame = document.createElement("div");
  frame.className = "haunt idle";

  const ticker = document.createElement("div");
  ticker.className = "ticker";
  const runsValue = document.createElement("span");
  runsValue.className = "ticker-figure";
  runsValue.textContent = "0";
  const tickerLabel = document.createElement("span");
  tickerLabel.className = "ticker-label";
  tickerLabel.textContent = `orders asked, of up to ${DEFAULT_NUM_RUNS.toLocaleString("en")}`;
  ticker.append(runsValue, tickerLabel);
  frame.append(ticker);

  const verdictSection = document.createElement("div");
  verdictSection.className = "verdict-section";
  verdictSection.hidden = true;

  const shrinkLog = document.createElement("ol");
  shrinkLog.className = "shrink-log";

  host.append(head, controls, frame, verdictSection);

  let worker: Worker | undefined;
  let shrinks = 0;

  button.addEventListener("click", hold);

  // The hero's button runs this same séance, so there is one run and one
  // result on the page rather than two that could disagree.
  return { hold };

  function hold(): void {
    // `aria-disabled` rather than `disabled` while the run is on: a disabled
    // button loses focus, which would drop a keyboard user back to the top of
    // the page at the one moment the page is doing something (Requirement 4.2).
    if (button.getAttribute("aria-disabled") === "true") return;
    worker?.terminate();
    shrinks = 0;
    runsValue.textContent = "0";
    shrinkLog.replaceChildren();
    verdictSection.replaceChildren();
    verdictSection.hidden = true;
    verdictSection.classList.remove("appear");
    frame.replaceChildren(ticker);
    frame.className = "haunt working";
    status.textContent = "Asking the spreadsheet…";
    status.className = "seance-status working";
    button.setAttribute("aria-disabled", "true");
    button.textContent = "Holding the séance…";

    // `new URL(..., import.meta.url)` is how Vite is told this is a worker
    // entry, in dev and in the built site alike.
    worker = new Worker(new URL("./seance-worker.ts", import.meta.url), { type: "module" });

    worker.addEventListener("message", (event: MessageEvent<SeanceMessage>) => {
      const message = event.data;
      switch (message.type) {
        case "asking":
          runsValue.textContent = String(message.runs);
          status.textContent = `${message.runs} orders asked so far. Both systems agree on all of them.`;
          return;
        case "diverged":
          runsValue.textContent = String(message.runs);
          status.textContent = `Order ${message.runs} disagreed. Shrinking it to the smallest order that still does.`;
          appendShrink(shrinkLog, `Order ${message.runs}`, message.inputs);
          return;
        case "shrink":
          shrinks = message.shrinks;
          appendShrink(shrinkLog, `Step ${message.shrinks}`, message.inputs, message.shrinks);
          return;
        case "verdict":
          finish(message);
          return;
        case "failure":
          status.textContent = `The séance could not be held: ${message.message}`;
          status.className = "seance-status error";
          frame.className = "haunt idle";
          release();
          return;
      }
    });

    worker.addEventListener("error", (event) => {
      status.textContent = `The séance could not be held: ${event.message}`;
      status.className = "seance-status error";
      frame.className = "haunt idle";
      release();
    });

    const start: StartSeance = {
      type: "start",
      capsuleId: oracle.manifest.id,
      base: document.baseURI,
      seed: DEFAULT_SEED,
      numRuns: DEFAULT_NUM_RUNS,
    };
    worker.postMessage(start);
  }

  function release(): void {
    button.setAttribute("aria-disabled", "false");
    button.textContent = "Hold the séance again";
    worker?.terminate();
    worker = undefined;
  }

  function finish(verdict: SeanceVerdict): void {
    runsValue.textContent = String(verdict.runs);
    if (verdict.ok) {
      status.textContent = `All ${verdict.runs.toLocaleString("en")} orders agreed. The rewrite answers what the spreadsheet answered.`;
      status.className = "seance-status agreed";
      frame.className = "haunt agreed";
      tickerLabel.textContent = "orders asked. Every one agreed.";
    } else {
      const total = verdict.shrinks || shrinks;
      status.textContent =
        `The rewrite disagrees. Found on order ${verdict.runs} with seed ${verdict.seed}, ` +
        `then shrunk ${total} ${total === 1 ? "time" : "times"} to the smallest order that still disagrees.`;
      status.className = "seance-status diverged";

      const reveal = revealFor(manifest.outputs, verdict.diffs);
      frame.replaceChildren(...(reveal ? revealView(oracle, reveal) : [ticker]));
      frame.className = "haunt diverged appear";

      verdictSection.replaceChildren(...evidenceView(manifest, verdict, shrinkLog));
      verdictSection.hidden = false;
      // The result was not there a moment ago, so it fades in once. Held still
      // under prefers-reduced-motion.
      verdictSection.classList.add("appear");
    }
    release();
    // After the display, so a listener that throws cannot leave the button
    // stuck on "Holding the séance…".
    onVerdict?.(verdict);
  }
}

/**
 * The disagreement, in the cell it happened in.
 *
 * The formula bar quotes the dead workbook's own formula for that cell, read
 * from the capsule, so the reader sees what the rewrite was trying to copy.
 * Both figures are real sentences ("The spreadsheet says −41.") with the
 * number set large inside them, so what a reader sees and what a screen reader
 * announces are the same statement.
 */
function revealView(oracle: Oracle, reveal: Reveal): HTMLElement[] {
  const output = oracle.manifest.outputs.find((o) => o.name === reveal.output);
  const nodes: HTMLElement[] = [];

  if (output) {
    const bar = document.createElement("p");
    bar.className = "formula-bar";
    const name = document.createElement("span");
    name.className = "name-box";
    name.textContent = output.cell;
    const fx = document.createElement("span");
    fx.className = "fx";
    fx.setAttribute("aria-hidden", "true");
    fx.textContent = "fx";
    const formula = document.createElement("code");
    formula.className = "formula";
    formula.textContent = oracle.explain(output.cell).formula ?? "";
    const what = document.createElement("span");
    what.className = "formula-name";
    what.textContent = humanLabel(output.name);
    bar.append(name, fx, formula, what);
    nodes.push(bar);
  }

  const figures = document.createElement("div");
  figures.className = "reveal";
  figures.append(revealSide("The spreadsheet says", reveal.dead, "dead"), revealSide("The rewrite says", reveal.rewrite, "rewrite"));
  nodes.push(figures);

  if (reveal.why) {
    const why = document.createElement("p");
    why.className = "reveal-why";
    why.textContent = reveal.why;
    nodes.push(why);
  }
  return nodes;
}

function revealSide(who: string, value: string, side: string): HTMLElement {
  const line = document.createElement("p");
  line.className = `reveal-side ${side}`;
  const label = document.createElement("span");
  label.className = "reveal-who";
  label.textContent = who;
  const figure = document.createElement("span");
  figure.className = "reveal-figure";
  figure.textContent = value;
  const stop = document.createElement("span");
  stop.className = "visually-hidden";
  stop.textContent = ".";
  line.append(label, " ", figure, stop);
  return line;
}

/** The smallest order in plain words, then the evidence behind two disclosures. */
function evidenceView(manifest: CapsuleManifest, verdict: SeanceVerdict, shrinkLog: HTMLElement): HTMLElement[] {
  const nodes: HTMLElement[] = [];

  if (verdict.counterexample) {
    const order = document.createElement("section");
    order.className = "smallest-order";
    const heading = document.createElement("h3");
    heading.textContent = "The smallest order they disagree on";
    const inputs = document.createElement("dl");
    inputs.className = "order-pairs";
    const declared = new Map(manifest.inputs.map((input) => [input.name, input]));
    for (const [name, value] of Object.entries(verdict.counterexample)) {
      inputs.append(inputPair(name, declared.get(name), value));
    }
    order.append(heading, inputs);
    nodes.push(order);
  }

  if (verdict.threw !== undefined) {
    const threw = document.createElement("p");
    threw.className = "error";
    threw.textContent = `The rewrite threw instead of answering: ${verdict.threw}`;
    nodes.push(threw);
    return nodes;
  }

  const rows = answerRows(manifest.outputs, verdict.dead ?? {}, verdict.rewrite ?? {});
  const disagreeing = rows.filter((row) => !row.agrees).length;

  const table = document.createElement("table");
  table.className = "side-by-side";
  const head = document.createElement("thead");
  head.append(headerRow(["Cell", "Output", "The spreadsheet", "The rewrite"]));
  const body = document.createElement("tbody");
  for (const row of rows) {
    const tr = document.createElement("tr");
    if (!row.agrees) tr.className = "disagrees";
    const cell = document.createElement("td");
    cell.className = "cell";
    cell.textContent = row.cell;
    const name = document.createElement("th");
    name.scope = "row";
    name.textContent = humanLabel(row.output);
    const dead = valueCell(row.dead, "dead");
    const rewrite = valueCell(row.rewrite, "rewrite");
    tr.append(cell, name, dead, rewrite);
    if (!row.agrees) {
      // Said in words as well as in colour, so the disagreement survives a
      // greyscale screen and a screen reader.
      const mark = document.createElement("span");
      mark.className = "disagrees-mark";
      mark.textContent = "disagrees";
      rewrite.append(mark);
    }
    body.append(tr);
  }
  table.append(head, body);

  nodes.push(
    disclosure(
      `Every answer for that order (${disagreeing} of ${rows.length} disagree)`,
      table,
    ),
    disclosure(`How the order was shrunk (${shrinkLog.children.length} ${shrinkLog.children.length === 1 ? "step" : "steps"} shown)`, shrinkLog),
  );
  return nodes;
}

function disclosure(summaryText: string, content: HTMLElement): HTMLElement {
  const details = document.createElement("details");
  details.className = "evidence";
  const summary = document.createElement("summary");
  summary.textContent = summaryText;
  const inner = document.createElement("div");
  inner.className = "evidence-body";
  inner.append(content);
  details.append(summary, inner);
  return details;
}

/**
 * One input of the counterexample: the capsule's own label above the value.
 *
 * The value goes through the same conversion the form uses, so a date reads as
 * a date rather than as the serial number the cell holds.
 */
function inputPair(name: string, input: CapsuleInput | undefined, value: CellInput): HTMLElement {
  const pair = document.createElement("div");
  pair.className = "pair";
  const term = document.createElement("dt");
  term.textContent = inputLabel(input ?? { name });
  const detail = document.createElement("dd");
  detail.textContent = value === null || value === "" ? BLANK_DISPLAY : input ? toFieldValue(input, value) : String(value);
  pair.append(term, detail);
  return pair;
}

function valueCell(text: string, side: string): HTMLElement {
  const td = document.createElement("td");
  td.className = side;
  td.textContent = text;
  return td;
}

function headerRow(labels: string[]): HTMLElement {
  const tr = document.createElement("tr");
  for (const label of labels) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    tr.append(th);
  }
  return tr;
}

/**
 * One line of the shrinking log.
 *
 * Shrinking reports a step whenever a smaller candidate still diverges, and
 * several consecutive steps often land on the same input. Printing that input
 * five times reads as five discoveries, so consecutive identical lines are
 * collapsed into one whose label names the range of steps it stands for.
 */
function appendShrink(log: HTMLElement, label: string, inputs: Record<string, CellInput>, step?: number): void {
  const line = describeInputs(inputs);
  const last = log.lastElementChild as HTMLElement | null;
  if (last?.dataset.inputs === line) {
    const from = last.dataset.from;
    if (from !== undefined && step !== undefined) {
      last.querySelector(".shrink-label")!.textContent = `Steps ${from}–${step}`;
    }
    return;
  }

  const item = document.createElement("li");
  item.dataset.inputs = line;
  if (step !== undefined) item.dataset.from = String(step);
  const name = document.createElement("span");
  name.className = "shrink-label";
  name.textContent = label;
  const detail = document.createElement("code");
  detail.className = "shrink-inputs";
  detail.textContent = line;
  item.append(name, detail);
  log.append(item);
  while (log.children.length > SHRINK_LOG_LIMIT) log.removeChild(log.firstElementChild!);
}
