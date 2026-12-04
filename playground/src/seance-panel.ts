/**
 * The séance itself: ask the dead system every question it ever accepted, and
 * see where the rewrite's answers differ (Requirement 2.2).
 *
 * Pressing the button hands the run to a Web Worker and renders what comes
 * back: the run count while it is still asking, then each shrinking step as the
 * failing input gets smaller, then the minimal counterexample with both sides'
 * answers side by side. The seed is fixed at 42 and shown, because a
 * counterexample nobody can reproduce is an anecdote.
 */
import type { CapsuleInput, CapsuleManifest, CapsuleOutput, CellInput } from "../../src/core/capsule.js";
import type { Oracle } from "../../src/core/oracle.js";
import { DEFAULT_NUM_RUNS, DEFAULT_SEED } from "../../src/diff/compare.js";
import { answerRows, describeInputs } from "./compare-view.js";
import { inputLabel, toFieldValue } from "./fields.js";
import { BLANK_DISPLAY } from "./format.js";
import { revealFor } from "./reveal.js";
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
  const { outputs } = manifest;
  host.replaceChildren();

  const heading = document.createElement("h2");
  heading.id = "seance-title";
  heading.textContent = "The séance";

  const explainer = document.createElement("p");
  explainer.className = "provenance";
  explainer.textContent =
    `Generate orders the spreadsheet would have accepted, ask both systems, and stop at the first disagreement. ` +
    `Seed ${DEFAULT_SEED}, up to ${DEFAULT_NUM_RUNS.toLocaleString("en")} orders, run in your browser.`;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "summon";
  button.textContent = "Hold the séance";

  const status = document.createElement("p");
  status.className = "seance-status";
  // polite, not assertive: the counter updates often and must not interrupt.
  status.setAttribute("aria-live", "polite");
  status.textContent = "Not yet held.";

  const counters = document.createElement("dl");
  counters.className = "counters";
  const runsValue = counter(counters, "Orders asked", "0");
  const shrinksValue = counter(counters, "Shrinking steps", "0");
  const seedValue = counter(counters, "Seed", String(DEFAULT_SEED));
  seedValue.classList.add("steady");

  const shrinkHeading = document.createElement("h3");
  shrinkHeading.textContent = "Shrinking";
  const shrinkLog = document.createElement("ol");
  shrinkLog.className = "shrink-log";
  const shrinkSection = document.createElement("section");
  shrinkSection.className = "shrink-section";
  shrinkSection.hidden = true;
  shrinkSection.append(shrinkHeading, shrinkLog);

  const verdictSection = document.createElement("section");
  verdictSection.className = "verdict-section";
  verdictSection.hidden = true;

  host.append(heading, explainer, button, status, counters, shrinkSection, verdictSection);

  let worker: Worker | undefined;

  button.addEventListener("click", hold);

  // The hero's button runs this same séance, so there is one run and one
  // result on the page rather than two that could disagree.
  return { hold };

  function hold(): void {
    // `aria-disabled` rather than `disabled` while the run is on: a disabled
    // button loses focus, which would drop a keyboard user back to the top of
    // the page at the one moment the page is doing something (Requirement 4.2).
    // So the button keeps focus and refuses the press instead.
    if (button.getAttribute("aria-disabled") === "true") return;
    worker?.terminate();
    runsValue.textContent = "0";
    shrinksValue.textContent = "0";
    shrinkLog.replaceChildren();
    shrinkSection.hidden = true;
    verdictSection.replaceChildren();
    verdictSection.hidden = true;
    verdictSection.classList.remove("appear");
    status.textContent = "Summoning the capsule in a worker…";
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
          status.textContent = `Asking orders the spreadsheet accepted… ${message.runs} so far, all agreed.`;
          return;
        case "diverged":
          runsValue.textContent = String(message.runs);
          status.textContent = `Order ${message.runs} disagreed. Shrinking it to the smallest order that still does.`;
          shrinkSection.hidden = false;
          appendShrink(shrinkLog, `order ${message.runs}`, message.inputs);
          return;
        case "shrink":
          shrinksValue.textContent = String(message.shrinks);
          appendShrink(shrinkLog, `step ${message.shrinks}`, message.inputs, message.shrinks);
          return;
        case "verdict":
          finish(message);
          return;
        case "failure":
          status.textContent = `The séance could not be held: ${message.message}`;
          status.className = "seance-status error";
          release();
          return;
      }
    });

    worker.addEventListener("error", (event) => {
      status.textContent = `The séance could not be held: ${event.message}`;
      status.className = "seance-status error";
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
    shrinksValue.textContent = String(verdict.shrinks);
    if (verdict.ok) {
      status.textContent = `Every one of ${verdict.runs.toLocaleString("en")} orders agreed. The rewrite answers what the spreadsheet answered.`;
      status.className = "seance-status agreed";
    } else {
      status.textContent = `The rewrite lied. Found on order ${verdict.runs} with seed ${verdict.seed}, shrunk ${verdict.shrinks} times to this:`;
      status.className = "seance-status diverged";
      verdictSection.replaceChildren(...counterexampleView(manifest, verdict));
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

/** The reveal, the minimal input, then both sides' answers to it in one table. */
function counterexampleView(manifest: CapsuleManifest, verdict: SeanceVerdict): HTMLElement[] {
  const { outputs } = manifest;
  const nodes: HTMLElement[] = [];

  // First, because it is the point: the two numbers that should have been one.
  const reveal = revealFor(outputs, verdict.diffs);
  if (reveal) nodes.push(revealView(reveal));

  if (verdict.counterexample) {
    const heading = document.createElement("h3");
    heading.textContent = "The smallest order that disagrees";
    const inputs = document.createElement("dl");
    inputs.className = "counterexample";
    const declared = new Map(manifest.inputs.map((input) => [input.name, input]));
    for (const [name, value] of Object.entries(verdict.counterexample)) {
      inputs.append(inputPair(name, declared.get(name), value));
    }
    nodes.push(heading, inputs);
  }

  if (verdict.threw !== undefined) {
    const threw = document.createElement("p");
    threw.className = "error";
    threw.textContent = `The rewrite threw instead of answering: ${verdict.threw}`;
    nodes.push(threw);
    return nodes;
  }

  const rows = answerRows(outputs, verdict.dead ?? {}, verdict.rewrite ?? {});
  const table = document.createElement("table");
  table.className = "side-by-side";
  const caption = document.createElement("caption");
  caption.textContent = "What each system answers for that order";
  const head = document.createElement("thead");
  head.append(headerRow(["Output", "The spreadsheet", "The rewrite"]));
  const body = document.createElement("tbody");
  for (const row of rows) {
    const tr = document.createElement("tr");
    if (!row.agrees) tr.className = "disagrees";

    const name = document.createElement("th");
    name.scope = "row";
    name.textContent = row.output;
    const address = document.createElement("span");
    address.className = "cell";
    address.textContent = row.cell;
    name.append(address);

    tr.append(name, valueCell(row.dead), valueCell(row.rewrite));
    if (!row.agrees) {
      // Said in words as well as in colour, so the disagreement survives a
      // greyscale screen and a screen reader.
      const mark = document.createElement("span");
      mark.className = "disagrees-mark";
      mark.textContent = "disagrees";
      tr.lastElementChild!.append(mark);
    }
    body.append(tr);
  }
  table.append(caption, head, body);
  nodes.push(table);
  return nodes;
}

/**
 * The disagreement, in two figures and one line of why.
 *
 * Both sentences are real sentences — "The spreadsheet says −41." — with the
 * figure set large inside them, so what a reader sees and what a screen reader
 * announces are the same statement.
 */
function revealView(reveal: { output: string; dead: string; rewrite: string; why?: string }): HTMLElement {
  const section = document.createElement("section");
  section.className = "reveal";
  section.append(revealSide("The spreadsheet says", reveal.dead, "dead"), revealSide("The rewrite says", reveal.rewrite, "rewrite"));
  if (reveal.why) {
    const why = document.createElement("p");
    why.className = "reveal-why";
    why.textContent = reveal.why;
    section.append(why);
  }
  return section;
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
  line.append(label, figure);
  return line;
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

function valueCell(text: string): HTMLElement {
  const td = document.createElement("td");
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
 * several consecutive steps often land on the same input — fast-check tried a
 * different component each time and got nowhere. Printing that input five
 * times reads as five discoveries, so consecutive identical lines are
 * collapsed into one whose label names the range of steps it stands for. The
 * step count itself is never fudged: the counter above the log still shows
 * every step the run took.
 */
function appendShrink(log: HTMLElement, label: string, inputs: Record<string, CellInput>, step?: number): void {
  const line = describeInputs(inputs);
  const last = log.lastElementChild as HTMLElement | null;
  if (last?.dataset.inputs === line) {
    // Same input as the line above: widen that line's label instead of adding one.
    const from = last.dataset.from;
    if (from !== undefined && step !== undefined) {
      last.querySelector(".shrink-label")!.textContent = `steps ${from}–${step}`;
    }
    return;
  }

  const item = document.createElement("li");
  item.dataset.inputs = line;
  if (step !== undefined) item.dataset.from = String(step);
  const name = document.createElement("span");
  name.className = "shrink-label";
  name.textContent = label;
  const detail = document.createElement("span");
  detail.className = "shrink-inputs";
  detail.textContent = line;
  item.append(name, detail);
  log.append(item);
  while (log.children.length > SHRINK_LOG_LIMIT) log.removeChild(log.firstElementChild!);
}

function counter(host: HTMLElement, label: string, initial: string): HTMLElement {
  const term = document.createElement("dt");
  term.textContent = label;
  const value = document.createElement("dd");
  value.textContent = initial;
  host.append(term, value);
  return value;
}


