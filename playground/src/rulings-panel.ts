/**
 * The ruling cards on screen: the undecided questions, and what answering one
 * writes down (Requirements 3.1, 3.2).
 *
 * The séance finds where the rewrite and the spreadsheet part company. It
 * cannot say which of them is right, and neither can this page. So each
 * divergence is shown as a card in plain language with the two answers beside
 * each other and the question left open, and the count of undecided cards is
 * kept in view: an open question is a visible state here, never something that
 * quietly passes.
 *
 * Pressing one of the two answers does not change the rewrite. It shows the
 * requirement the ruling writes, in EARS form, which is the artefact that
 * survives: the spreadsheet is gone, the séance is a run, and the requirement
 * is the only one of the three that a person can read next year. The text is
 * generated from the capsule's data by `rulings.ts`, with no model involved.
 */
import type { CapsuleManifest } from "../../src/core/capsule.js";
import {
  CARD_QUESTION,
  DECISION_LABELS,
  DECISION_STATES,
  cardSubject,
  decisionsFor,
  earsRequirement,
  ledgerCards,
  rulingNote,
  threwNote,
  verdictCard,
  type Decision,
  type RulingCard,
} from "./rulings.js";
import type { SeanceVerdict } from "./seance-protocol.js";
import { humanLabel } from "./fields.js";

export interface RulingsPanel {
  /** Offer the séance's verdict for ruling. Called once per run. */
  show(verdict: SeanceVerdict): void;
}

export function mountRulings(host: HTMLElement, manifest: CapsuleManifest): RulingsPanel {
  host.replaceChildren();

  const heading = document.createElement("h2");
  heading.id = "rulings-title";
  heading.textContent = "Who is right?";

  const explainer = document.createElement("p");
  explainer.className = "standfirst";
  explainer.textContent =
    "A disagreement is not a bug yet. Either the spreadsheet was right, or it was wrong and the business lived with " +
    "it for five years. Only a person can say which, and whatever they decide becomes a requirement.";

  const tally = document.createElement("p");
  tally.className = "ruling-tally";
  // polite: the tally changes as cards are ruled, and must not interrupt.
  tally.setAttribute("aria-live", "polite");

  const list = document.createElement("div");
  list.className = "ruling-cards";

  const empty = document.createElement("p");
  empty.className = "placeholder";
  empty.textContent = "Nothing to rule on yet. Hold the séance above, and any disagreement it finds lands here.";

  const head = document.createElement("div");
  head.className = "act-head";
  head.append(heading, explainer);
  host.append(head, tally, list, empty);

  /** Every card on screen, by key, with the ruling it currently carries. */
  const shown = new Map<string, { card: RulingCard; decision?: Decision }>();

  for (const card of ledgerCards(manifest)) addCard(card);
  updateTally();

  return {
    show(verdict) {
      const card = verdictCard(manifest, verdict);
      if (!card) {
        updateTally();
        return;
      }
      if (!shown.has(card.key)) addCard(card);
      updateTally();
    },
  };

  function addCard(card: RulingCard): void {
    shown.set(card.key, { card });
    empty.hidden = true;
    const view = cardView(card, (decision) => {
      shown.set(card.key, { card, decision });
      updateTally();
    });
    // A card that arrives from a run fades in once, held still under
    // prefers-reduced-motion.
    view.classList.add("appear");
    list.append(view);
  }

  /**
   * How many questions are still open.
   *
   * Said in words rather than shown only as a colour, and never omitted when it
   * is zero: "all ruled" is a different statement from an empty panel.
   */
  function updateTally(): void {
    const total = shown.size;
    const undecided = [...shown.values()].filter((entry) => entry.decision === undefined && entry.card.quirk.ruling === "undecided").length;
    if (total === 0) {
      tally.textContent = "No quirks on the ledger yet.";
      tally.className = "ruling-tally";
      empty.hidden = false;
      return;
    }
    tally.textContent =
      undecided === 0
        ? `${total} ${plural(total, "quirk")}, all ruled.`
        : `${undecided} of ${total} ${plural(total, "quirk")} still undecided.`;
    tally.className = undecided === 0 ? "ruling-tally settled" : "ruling-tally undecided";
  }
}

/** One card: the order, both answers, the question, the two buttons, the requirement. */
function cardView(card: RulingCard, onRule: (decision: Decision) => void): HTMLElement {
  const article = document.createElement("article");
  article.className = "ruling-card";

  const title = document.createElement("h3");
  title.id = `ruling-${slug(card.key)}`;
  title.textContent = card.disagreements.length > 0
    ? sentenceList(card.disagreements.map((d) => humanLabel(d.output)))
    : cardSubject(card);
  article.setAttribute("aria-labelledby", title.id);

  const state = document.createElement("p");
  state.className = "ruling-state undecided";
  state.textContent = "Undecided";

  const situation = document.createElement("p");
  situation.className = "situation";
  situation.textContent = card.situation;

  article.append(title, state, situation);

  if (card.disagreements.length > 0) {
    // One small table: each disputed output, and what each side answered.
    const answers = document.createElement("table");
    answers.className = "two-answers";
    const head = document.createElement("thead");
    const headRow = document.createElement("tr");
    for (const label of ["", "The spreadsheet", "The rewrite"]) {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = label;
      headRow.append(th);
    }
    head.append(headRow);
    const body = document.createElement("tbody");
    for (const disagreement of card.disagreements) {
      const tr = document.createElement("tr");
      const name = document.createElement("th");
      name.scope = "row";
      name.textContent = humanLabel(disagreement.output);
      const address = document.createElement("span");
      address.className = "cell";
      address.textContent = disagreement.cell;
      name.append(" ", address);
      const dead = document.createElement("td");
      dead.className = "dead";
      dead.textContent = disagreement.dead;
      const rewrite = document.createElement("td");
      rewrite.className = "rewrite";
      rewrite.textContent = disagreement.rewrite;
      tr.append(name, dead, rewrite);
      body.append(tr);
    }
    answers.append(head, body);
    article.append(answers);
  } else {
    const summary = document.createElement("p");
    summary.className = "hint";
    summary.textContent = card.summary;
    article.append(summary);
  }

  if (card.threw !== undefined) {
    const threw = document.createElement("p");
    threw.className = "hint error";
    threw.textContent = threwNote(card.threw);
    article.append(threw);
  }

  if (card.onLedger) {
    const already = document.createElement("p");
    already.className = "hint";
    already.textContent = `Already on the ledger as "${card.onLedger}".`;
    article.append(already);
  }

  const question = document.createElement("p");
  question.className = "question";
  question.textContent = CARD_QUESTION;

  const actions = document.createElement("div");
  actions.className = "ruling-actions";
  actions.setAttribute("role", "group");
  actions.setAttribute("aria-labelledby", title.id);

  const ears = document.createElement("section");
  ears.className = "ears";
  ears.hidden = true;
  const earsHeading = document.createElement("h4");
  earsHeading.textContent = "The requirement this writes";
  const earsText = document.createElement("p");
  earsText.className = "ears-text";
  const earsNote = document.createElement("p");
  earsNote.className = "hint";
  ears.append(earsHeading, earsText, earsNote);

  const buttons = new Map<Decision, HTMLButtonElement>();
  for (const decision of decisionsFor(card)) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "rule";
    button.textContent = DECISION_LABELS[decision];
    // A ruling is a choice between two, so the pressed one is announced as such
    // and can be changed by choosing the other.
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => {
      rule(decision);
      onRule(decision);
    });
    buttons.set(decision, button);
    actions.append(button);
  }

  article.append(question, actions, ears);

  // A ledger quirk that someone already ruled arrives settled, showing the
  // requirement its ruling wrote rather than asking the question again.
  if (card.quirk.ruling !== "undecided") rule(card.quirk.ruling);

  return article;

  function rule(decision: Decision): void {
    state.textContent = DECISION_STATES[decision];
    state.className = `ruling-state ruled ${decision}`;
    article.classList.add("ruled");
    for (const [which, button] of buttons) button.setAttribute("aria-pressed", String(which === decision));
    earsText.textContent = earsRequirement(card, decision);
    earsNote.textContent = rulingNote(decision);
    ears.hidden = false;
  }
}

/** ["Damage credit", "Order total"] as "Damage credit and order total". */
function sentenceList(items: string[]): string {
  const lowered = items.map((item, i) => (i === 0 ? item : item.charAt(0).toLowerCase() + item.slice(1)));
  if (lowered.length <= 1) return lowered.join("");
  return `${lowered.slice(0, -1).join(", ")} and ${lowered[lowered.length - 1]}`;
}

function plural(n: number, word: string): string {
  return n === 1 ? word : `${word}s`;
}

/** A key, made safe for an id attribute. */
function slug(key: string): string {
  return key.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "card";
}
