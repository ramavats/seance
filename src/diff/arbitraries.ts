/**
 * Generators derived from a capsule manifest.
 *
 * A capsule declares the shape of the inputs the dead system accepted: types,
 * bounds, decimals, options, whether a blank cell was allowed, and the dates it
 * ran between. This module turns those declarations into fast-check arbitraries
 * so differential testing explores the same input space the dead system lived
 * in, and nothing outside it (Requirements 1.1, 1.3).
 *
 * Values are biased toward boundaries, because that is where replacements lie:
 * the first pumpkin, the thousandth, the last day of the month, 29 February, a
 * blank tier, and a price that lands exactly on a rounding half (Requirement
 * 1.2). Uniform values alone almost never hit these: a uniform integer in
 * 1..5000 picks the minimum once in five thousand runs.
 *
 * Browser-safe, but it lives in src/diff and is not bound by that rule.
 */
import fc from "fast-check";
import type { CapsuleInput, CapsuleManifest, CellInput } from "../core/capsule.js";

/**
 * Mixing weights for every input: one part hand-picked boundary values to four
 * parts uniform values. Boundaries stay a minority so that ordinary inputs are
 * still covered, while each individual boundary becomes orders of magnitude
 * more likely than chance would make it.
 */
const BOUNDARY_WEIGHT = 1;
const UNIFORM_WEIGHT = 4;

/** Used when a numeric input declares no bounds at all. */
const DEFAULT_MIN = 0;
const DEFAULT_SPAN = 1000;
/** Decimals assumed for a "number" input that does not declare any. */
const DEFAULT_DECIMALS = 2;
/** Used when a date input declares no range. */
const DEFAULT_MIN_DATE = "2000-01-01";
const DEFAULT_MAX_DATE = "2030-12-31";
/** Keeps the boundary set small enough to stay meaningfully biased. */
const MAX_BOUNDARIES = 96;
/** Longest text generated for a text input with no declared options. */
const MAX_TEXT_LENGTH = 24;

/** Excel's fictional 29 Feb 1900. Offered only when a capsule's range includes it. */
const EXCEL_PHANTOM_LEAP_DAY = "1900-02-29";

interface Generators {
  /** Values spread across the whole declared space. */
  uniform: fc.Arbitrary<CellInput>;
  /** The interesting edges of that space, in order of how minimal they are. */
  boundaries: CellInput[];
}

/**
 * The arbitrary for one declared input.
 *
 * `extraBoundaries` are values worth revisiting that the type alone does not
 * reveal, such as the thresholds recorded in a quirk's example. Anything not
 * valid for the input is dropped rather than generated.
 */
export function arbitraryFor(input: CapsuleInput, extraBoundaries: readonly CellInput[] = []): fc.Arbitrary<CellInput> {
  const { uniform } = generatorsFor(input);
  const picked = boundaryValuesFor(input, extraBoundaries);
  if (picked.length === 0) return uniform;

  // Boundaries come first so that cross-shrinking can collapse a failing value
  // onto the most minimal boundary (the declared minimum, or blank).
  return fc.oneof(
    { withCrossShrink: true },
    { weight: BOUNDARY_WEIGHT, arbitrary: fc.constantFrom(...picked) },
    { weight: UNIFORM_WEIGHT, arbitrary: uniform },
  );
}

/**
 * The boundary values offered for an input, most minimal first: the declared
 * bounds, blank, rounding halves, month ends and 29 February, plus any
 * thresholds passed in. Exported so a report (or a test) can show exactly which
 * edges a comparison run was aiming at.
 */
export function boundaryValuesFor(input: CapsuleInput, extraBoundaries: readonly CellInput[] = []): CellInput[] {
  const candidates = [
    ...generatorsFor(input).boundaries,
    ...extraBoundaries.filter((v) => isValidValue(input, v)),
  ];
  if (input.allowBlank) candidates.unshift(null);
  return dedupe(candidates).slice(0, MAX_BOUNDARIES);
}

/** One record of inputs, keyed by the capsule's own names for them. */
export function inputsArbitrary(manifest: CapsuleManifest): fc.Arbitrary<Record<string, CellInput>> {
  const thresholds = declaredThresholds(manifest);
  const shape: Record<string, fc.Arbitrary<CellInput>> = {};
  for (const input of manifest.inputs) {
    shape[input.name] = arbitraryFor(input, thresholds[input.name] ?? []);
  }
  return fc.record(shape);
}

/**
 * Values the capsule itself calls out as interesting: every input value that
 * appears in a quirk's minimal example. A quirk is the record of a boundary
 * someone already got wrong, so those values stay in the generator forever.
 */
export function declaredThresholds(manifest: CapsuleManifest): Record<string, CellInput[]> {
  const byInput: Record<string, CellInput[]> = {};
  for (const quirk of manifest.quirks ?? []) {
    for (const [name, value] of Object.entries(quirk.example ?? {})) {
      (byInput[name] ??= []).push(value);
    }
  }
  for (const name of Object.keys(byInput)) byInput[name] = dedupe(byInput[name]);
  return byInput;
}

/** Would the dead system have accepted this value in this cell? */
export function isValidValue(input: CapsuleInput, value: CellInput): boolean {
  if (value === null || value === "") return input.allowBlank === true;
  switch (input.type) {
    case "boolean":
      return typeof value === "boolean";
    case "text":
      return typeof value === "string" && (input.options === undefined || input.options.includes(value));
    case "date": {
      if (typeof value !== "string" || !isRealIsoDate(value)) return value === EXCEL_PHANTOM_LEAP_DAY && withinDateRange(input, value);
      return withinDateRange(input, value);
    }
    case "integer":
      return typeof value === "number" && Number.isInteger(value) && withinBounds(input, value);
    case "number":
      return typeof value === "number" && Number.isFinite(value) && withinBounds(input, value);
  }
}

function generatorsFor(input: CapsuleInput): Generators {
  switch (input.type) {
    case "boolean":
      return { uniform: fc.boolean(), boundaries: [] };
    case "text":
      return textGenerators(input);
    case "date":
      return dateGenerators(input);
    case "integer":
    case "number":
      return numberGenerators(input);
  }
}

// --- numbers -----------------------------------------------------------------

function numberGenerators(input: CapsuleInput): Generators {
  const { decimals, scale, min, max } = numericRange(input);
  const step = 1 / scale;
  const quantize = (v: number) => Math.round(v * scale) / scale;
  const uniform = fc
    .integer({ min: Math.round(min * scale), max: Math.round(max * scale) })
    .map((n) => n / scale);

  const mid = quantize((min + max) / 2);
  const candidates = [min, max, quantize(min + step), quantize(max - step), mid];
  if (min < 0 && max > 0) candidates.push(0, step, -step);

  if (decimals > 0) {
    // Halves at the declared precision, and one digit finer than it: the values
    // where rounding has to choose a direction. ROUND(-10.5, 0) = -11 in Excel
    // but -10 in JavaScript, which is exactly the kind of lie we are hunting.
    const bases = dedupe([Math.ceil(min), Math.trunc(mid), Math.floor(max)]) as number[];
    for (const base of bases) {
      candidates.push(base - 0.5, base + 0.5);
      // A trailing 5 at the last declared decimal, e.g. 10.05 for decimals=2.
      candidates.push(quantize(base + 5 * step), quantize(base - 5 * step));
      // Half a step finer than declared, e.g. 1.005 for decimals=2.
      candidates.push(base + step / 2, base - step / 2);
    }
  }

  const boundaries = candidates.filter((v) => isValidValue(input, v));
  return { uniform, boundaries };
}

function numericRange(input: CapsuleInput) {
  const decimals = input.type === "integer" ? 0 : (input.decimals ?? DEFAULT_DECIMALS);
  const scale = 10 ** decimals;
  const min = input.min ?? DEFAULT_MIN;
  const max = Math.max(min, input.max ?? min + DEFAULT_SPAN);
  return { decimals, scale, min, max };
}

function withinBounds(input: CapsuleInput, value: number): boolean {
  const { min, max } = numericRange(input);
  return value >= min && value <= max;
}

// --- text --------------------------------------------------------------------

function textGenerators(input: CapsuleInput): Generators {
  if (input.options && input.options.length > 0) {
    // Requirement 1.3: nothing the dead system would not have seen in this cell.
    return { uniform: fc.constantFrom(...input.options), boundaries: [...input.options] };
  }
  const uniform = fc.string({ minLength: input.allowBlank ? 0 : 1, maxLength: MAX_TEXT_LENGTH });
  return { uniform, boundaries: [" ", "0"] };
}

// --- dates -------------------------------------------------------------------

function dateGenerators(input: CapsuleInput): Generators {
  const minIso = input.minDate ?? DEFAULT_MIN_DATE;
  const maxIso = input.maxDate ?? DEFAULT_MAX_DATE;
  const minDay = isoToDay(minIso);
  const maxDay = Math.max(minDay, isoToDay(maxIso));
  const uniform = fc.integer({ min: minDay, max: maxDay }).map(dayToIso);

  const candidates: string[] = [dayToIso(minDay), dayToIso(maxDay)];
  for (const iso of monthEdges(minDay, maxDay)) candidates.push(iso);
  if (minDay <= isoToDay(EXCEL_PHANTOM_LEAP_DAY) && isoToDay(EXCEL_PHANTOM_LEAP_DAY) <= maxDay) {
    candidates.push(EXCEL_PHANTOM_LEAP_DAY);
  }

  return { uniform, boundaries: candidates.filter((v) => isValidValue(input, v)) };
}

/**
 * The first and last day of every month in range, newest leap day first.
 * Month ends drive EOMONTH and payment terms; 29 February breaks the rest.
 */
function monthEdges(minDay: number, maxDay: number): string[] {
  const start = new Date(minDay * 86_400_000);
  const end = new Date(maxDay * 86_400_000);
  const leapDays: string[] = [];
  const ends: string[] = [];
  const firsts: string[] = [];
  for (let y = start.getUTCFullYear(), m = start.getUTCMonth(); ; ) {
    const first = Date.UTC(y, m, 1) / 86_400_000;
    const last = Date.UTC(y, m + 1, 0) / 86_400_000;
    if (first > maxDay) break;
    if (first >= minDay) firsts.push(dayToIso(first));
    if (last <= maxDay && last >= minDay) {
      const iso = dayToIso(last);
      (m === 1 && isLeapYear(y) ? leapDays : ends).push(iso);
    }
    if (++m > 11) {
      m = 0;
      y++;
    }
    if (y > end.getUTCFullYear() + 1) break;
  }
  // Month ends before month starts: EOMONTH and payment terms turn on the end.
  return [...leapDays, ...ends, ...firsts];
}

function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function withinDateRange(input: CapsuleInput, iso: string): boolean {
  const day = isoToDay(iso);
  return day >= isoToDay(input.minDate ?? DEFAULT_MIN_DATE) && day <= isoToDay(input.maxDate ?? DEFAULT_MAX_DATE);
}

function isRealIsoDate(iso: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && dayToIso(isoToDay(iso)) === iso;
}

/** Days since the Unix epoch. A plain integer axis, so dates shrink like numbers. */
function isoToDay(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

function dayToIso(day: number): string {
  return new Date(day * 86_400_000).toISOString().slice(0, 10);
}

function dedupe<T>(values: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const v of values) {
    const key = `${typeof v}:${String(v)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
  }
  return out;
}
