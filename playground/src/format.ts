/**
 * Showing the dead system's answers the way the dead system showed them.
 *
 * The oracle answers with raw cell values: a date is an Excel serial number, a
 * boolean is a boolean, an error is `{ error: "#DIV/0!" }`, and a blank cell is
 * null. Rendering those verbatim would put "45321" where a date belongs, so
 * each output is formatted according to the type the capsule declares for it.
 *
 * Nothing here touches the DOM, so it can be tested in Node.
 */
import type { CapsuleOutput, CellOutput } from "../../src/core/capsule.js";
import { serialToIso } from "../../src/core/oracle.js";

/** Shown where the dead system left a cell empty. Never an empty string: blank is an answer. */
export const BLANK_DISPLAY = "(blank)";

export function isCellError(value: CellOutput): value is { error: string } {
  return typeof value === "object" && value !== null && "error" in value;
}

/**
 * A number as a spreadsheet would show it.
 *
 * Excel carries 15 significant digits, so 0.1 + 0.2 reads as 0.3 there while
 * JavaScript prints 0.30000000000000004. Matching Excel's precision keeps
 * binary-float noise out of the answers on screen; it does not change what the
 * oracle computed, and comparisons still run on the full values.
 */
export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  return String(Number(n.toPrecision(15)));
}

/** The largest serial the 1900 date system can express: 9999-12-31. */
const MAX_EXCEL_SERIAL = 2_958_465;

/**
 * A date output's serial number, as a date.
 *
 * A serial outside the range Excel can express is shown as the number it is,
 * rather than crashing the page on an impossible date. That only happens when
 * a formula produces something the capsule did not expect, which is exactly
 * when the screen needs to keep working.
 */
function formatDateSerial(serial: number): string {
  if (!Number.isFinite(serial) || serial < 0 || serial > MAX_EXCEL_SERIAL) return formatNumber(serial);
  return serialToIso(serial);
}

/** One answer, as text. Always a non-empty string, so no answer renders as nothing. */
export function formatOutput(spec: CapsuleOutput, value: CellOutput): string {
  if (isCellError(value)) return value.error;
  if (value === null || value === undefined || value === "") return BLANK_DISPLAY;
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (typeof value === "number") return spec.type === "date" ? formatDateSerial(value) : formatNumber(value);
  return String(value);
}
