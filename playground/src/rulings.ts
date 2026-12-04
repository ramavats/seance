/**
 * Ruling cards: a divergence put to a person, in words, and the requirement
 * their answer writes (Requirements 3.1, 3.2).
 *
 * A divergence found by the séance is not yet a bug. Either the spreadsheet was
 * right and the rewrite is wrong, or the spreadsheet was wrong and somebody
 * decided to live with it for five years. Only a person can say which, so the
 * divergence becomes a card: the order it happened on, both answers, and the
 * question. Until that question is answered the card reads "undecided", which
 * is a state the page shows rather than a gap it papers over.
 *
 * Once it is answered, the ruling is not left as a mood. It is written out as a
 * requirement in EARS form — the same form the specs in `.kiro/specs` use — so
 * the thing the dead system knew ends up in a document that outlives both.
 *
 * Everything here is derived from capsule data by code. No model is consulted,
 * so the sentence a judge reads in January is the sentence written today:
 *
 *   - the quirk is composed by `offerQuirk`, the same function the CLI and the
 *     MCP server use, so a card is exactly what would be appended to the ledger
 *     (ruled `undecided`, because this code may not rule);
 *   - both answers are formatted by `formatOutput`, so a card says what the
 *     side-by-side table says;
 *   - the consequences each ruling describes are the consequences `ledger.ts`
 *     actually applies: `reproduce` keeps the comparison in force, `fix`
 *     excludes that order from it.
 *
 * Nothing here touches the DOM, so it can be tested in Node.
 */
import type { CapsuleInput, CapsuleManifest, CellInput, Quirk, QuirkRuling } from "../../src/core/capsule.js";
import { serialToIso } from "../../src/core/oracle.js";
import type { CompareResult, OutputDiff } from "../../src/diff/compare.js";
import { offerQuirk, undecidedQuirks } from "../../src/diff/ledger.js";
import { humanLabel, inputLabel } from "./fields.js";
import { formatNumber, formatOutput } from "./format.js";
import type { SeanceVerdict } from "./seance-protocol.js";

/** A ruling a person may make. `undecided` is the state of a card, never a decision. */
export type Decision = Exclude<QuirkRuling, "undecided">;

/** The two buttons, in the words the page puts on them. */
export const DECISION_LABELS: Record<Decision, string> = {
  reproduce: "The spreadsheet was right",
  fix: "The rewrite is right",
};

/** How a card names a ruling once it has been made. */
export const DECISION_STATES: Record<Decision, string> = {
  reproduce: "Ruled: the spreadsheet was right, so the rewrite must match it",
  fix: "Ruled: the rewrite is right, the spreadsheet was wrong",
};

/** Shown where a value is absent. A blank cell is an answer, so it is named. */
const BLANK = "blank";

/** One value from the quirk's example, said in the capsule's own words. */
export interface Condition {
  /** The input's name in the capsule. */
  name: string;
  /** What to call it in a sentence: the capsule's description, or its name made readable. */
  phrase: string;
  /** The value, as a person would read it: "7.00", "blank", "2019-03-04". */
  value: string;
}

/** One output the two systems answered differently, both answers already formatted. */
export interface Disagreement {
  output: string;
  cell: string;
  /** What the dead system answered. */
  dead: string;
  /** What the rewrite answered. */
  rewrite: string;
  /** Both answers as numbers, when both are numbers: what the card's bars measure. */
  magnitudes?: { dead: number; rewrite: number };
}

/** A divergence, ready to be read out and ruled on. */
export interface RulingCard {
  /** Stable identity for the list: the quirk's id, or the divergence it came from. */
  key: string;
  /** The quirk this card is about, with whatever ruling the ledger holds. */
  quirk: Quirk;
  /** The inputs that bring the divergence out. Empty when the quirk records no example. */
  conditions: Condition[];
  /** The order, in one sentence (Requirement 3.1). */
  situation: string;
  /** The outputs in question. Empty when the quirk predates the comparison that found it. */
  disagreements: Disagreement[];
  /** Set when the rewrite threw instead of answering. Then "the new one is right" is not on offer. */
  threw?: string;
  /** The quirk's own one-line summary: what the card falls back to. */
  summary: string;
  /** The id of the quirk already on the ledger covering this, when there is one. */
  onLedger?: string;
}

/** The question every card ends with. There is no default answer. */
export const CARD_QUESTION = "Which is right?";

/**
 * The cards the capsule arrives with: every quirk nobody has ruled on.
 *
 * These carry no answers, because a quirk records the question rather than the
 * run that found it. The summary stands in for them.
 */
export function ledgerCards(manifest: CapsuleManifest): RulingCard[] {
  return undecidedQuirks(manifest).map((quirk) => cardFor(manifest, quirk));
}

/**
 * The card a séance verdict deserves, or null when the two systems agreed.
 *
 * The quirk is composed by the ledger's own `offerQuirk`, so the card is the
 * quirk that would be appended — ruled `undecided`, example set to the shrunk
 * counterexample. When the ledger already covers this divergence, that quirk is
 * shown instead and `onLedger` says so, so the same question is not asked twice.
 */
export function verdictCard(manifest: CapsuleManifest, verdict: SeanceVerdict): RulingCard | null {
  const offer = offerQuirk(manifest, asCompareResult(verdict));
  if (!offer) return null;
  const quirk = offer.quirk ?? offer.existing;
  if (!quirk) return null;
  const card = cardFor(manifest, quirk, verdict.diffs, verdict.threw);
  return offer.quirk ? card : { ...card, onLedger: offer.existing?.id };
}

/** The verdict in the shape the ledger reads results in. */
function asCompareResult(verdict: SeanceVerdict): CompareResult {
  return {
    ok: verdict.ok,
    runs: verdict.runs,
    seed: verdict.seed,
    counterexample: verdict.counterexample,
    shrinks: verdict.shrinks,
    diffs: verdict.diffs,
    threw: verdict.threw,
    // The playground applies no exclusions: every quirk here is still a question.
    excluded: 0,
  };
}

/** One quirk, plus the answers from the run that found it when they are known. */
export function cardFor(
  manifest: CapsuleManifest,
  quirk: Quirk,
  diffs: readonly OutputDiff[] = [],
  threw?: string,
): RulingCard {
  const conditions = conditionsOf(manifest, quirk.example ?? {});
  const disagreements = diffs.map((diff) => toDisagreement(manifest, diff));
  return {
    key: quirk.id || offeredKey(quirk, disagreements),
    quirk,
    conditions,
    situation: situationOf(conditions),
    disagreements,
    ...(threw !== undefined ? { threw } : {}),
    summary: quirk.summary,
  };
}

/**
 * The requirement a ruling writes, in EARS form (Requirement 3.2).
 *
 * One sentence: the inputs as the WHEN condition, the obligation as the SHALL.
 * A quirk with no example states no condition, so it becomes the ubiquitous
 * form ("THE SYSTEM SHALL …") rather than a WHEN with nothing in it.
 */
export function earsRequirement(card: RulingCard, decision: Decision): string {
  const when = card.conditions.length
    ? `WHEN ${joinAnd(card.conditions.map((c) => `${c.phrase} is ${c.value}`))} `
    : "";
  return `${when}THE SYSTEM SHALL ${obligation(card, decision)}`;
}

/** What the SHALL demands, which is the only part the ruling changes. */
function obligation(card: RulingCard, decision: Decision): string {
  if (card.disagreements.length === 0) {
    // A quirk that predates the run that would have measured it: its summary is
    // the most precise thing on record, so it is quoted rather than guessed at.
    return decision === "reproduce"
      ? sentence(`reproduce the spreadsheet's behaviour: ${card.summary}`)
      : sentence(`depart from the spreadsheet's behaviour, as ruled: ${card.summary}`);
  }

  const dead = joinAnd(card.disagreements.map((d) => `${d.output} ${d.dead}`));
  if (decision === "reproduce") {
    return card.threw !== undefined
      ? sentence(`answer ${dead}, as the spreadsheet did, rather than failing`)
      : sentence(`answer ${dead}, as the spreadsheet did`);
  }

  const rewrite = joinAnd(card.disagreements.map((d) => `${d.output} ${d.rewrite}`));
  return sentence(`answer ${rewrite}, deliberately departing from the spreadsheet's ${dead}`);
}

/**
 * What the ruling does to the comparison, said plainly.
 *
 * These are the rules `exclusionFor` applies, not a paraphrase of them: a card
 * must not promise a consequence the ledger does not deliver.
 */
export function rulingNote(decision: Decision): string {
  return decision === "reproduce"
    ? 'Goes on the ledger ruled "reproduce": the rewrite must match the spreadsheet here, and the séance keeps testing this order.'
    : 'Goes on the ledger ruled "fix": this order is excluded from the séance, and the reason is kept beside the ruling.';
}

/** Why "the new one is right" is not on offer for a rewrite that crashed. */
export function threwNote(threw: string): string {
  return `The rewrite threw instead of answering: ${threw}. A crash is not an answer, so there is nothing here to prefer over the spreadsheet.`;
}

/** The decisions a card may be ruled with. A crash leaves only one honest answer. */
export function decisionsFor(card: RulingCard): Decision[] {
  return card.threw !== undefined ? ["reproduce"] : ["reproduce", "fix"];
}

/** The outputs a card is about, for its heading. */
export function cardSubject(card: RulingCard): string {
  const named = card.disagreements.map((d) => d.output);
  return named.length ? named.join(", ") : "The spreadsheet's behaviour";
}

/** The quirk's example, in the capsule's input order, said in words. */
function conditionsOf(manifest: CapsuleManifest, example: Record<string, CellInput>): Condition[] {
  const declared = new Map(manifest.inputs.map((input) => [input.name, input]));
  const named = manifest.inputs.filter((input) => input.name in example).map((input) => input.name);
  // A hand-written quirk may name something the manifest does not declare. It is
  // still a condition, and is shown after the declared ones in a fixed order.
  const extra = Object.keys(example)
    .filter((name) => !declared.has(name))
    .sort();
  return [...named, ...extra].map((name) => {
    const input = declared.get(name);
    return {
      name,
      phrase: phraseFor(name, input),
      value: describeInputValue(example[name], input),
    };
  });
}

/**
 * What to call an input in a sentence.
 *
 * The capsule's own description is the best words anyone wrote for it, so it is
 * used, cut at the first semicolon or full stop: "Customer tier; blank for
 * walk-in customers" is a label plus a note, and only the label belongs in the
 * middle of a sentence.
 */
function phraseFor(name: string, input: CapsuleInput | undefined): string {
  return (input ? inputLabel(input) : humanLabel(name)).toLowerCase();
}

/** One input value, as a person reads it rather than as the cell holds it. */
export function describeInputValue(value: CellInput | undefined, input?: CapsuleInput): string {
  if (value === null || value === undefined || value === "") return BLANK;
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (input?.type === "date") return serialToIso(value);
    // The capsule's own precision: money declared to two decimals reads as 7.00.
    return input?.decimals !== undefined ? value.toFixed(input.decimals) : formatNumber(value);
  }
  return String(value);
}

/** Both answers to one output, formatted the way the rest of the page formats answers. */
function toDisagreement(manifest: CapsuleManifest, diff: OutputDiff): Disagreement {
  const spec = manifest.outputs.find((o) => o.name === diff.output) ?? { name: diff.output, cell: diff.cell };
  const numeric = typeof diff.dead === "number" && typeof diff.replacement === "number";
  return {
    output: diff.output,
    cell: diff.cell,
    dead: formatOutput(spec, diff.dead),
    rewrite: formatOutput(spec, diff.replacement),
    ...(numeric ? { magnitudes: { dead: diff.dead as number, rewrite: diff.replacement as number } } : {}),
  };
}

/** The order, in one sentence. */
function situationOf(conditions: readonly Condition[]): string {
  if (conditions.length === 0) return "Any order: the quirk records no example.";
  return sentence(`A case where ${joinAnd(conditions.map((c) => `${c.phrase} is ${c.value}`))}`);
}

/**
 * An offered quirk has no id yet — the capsule's writer mints that on append —
 * so a card gets its identity from the divergence it describes, which is stable
 * for a fixed seed.
 */
function offeredKey(quirk: Quirk, disagreements: readonly Disagreement[]): string {
  const example = Object.entries(quirk.example ?? {})
    .map(([name, value]) => `${name}=${String(value)}`)
    .sort()
    .join(",");
  return `offered:${example}:${disagreements.map((d) => d.output).join(",")}`;
}

/** "a", "a and b", "a, b and c". */
function joinAnd(parts: readonly string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** One sentence, ending in exactly one full stop. */
function sentence(text: string): string {
  const trimmed = text.trim();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}
