/**
 * The capsule format: a sealed, runnable record of how a dead system behaved.
 *
 * A capsule is a folder:
 *   capsule.json   – this manifest
 *   workbook.xlsx  – the dead system itself (for spreadsheet capsules)
 *
 * The manifest names the cells that count as inputs and outputs, the shape of
 * valid inputs (so property-based tests generate realistic cases), and the
 * quirks ledger: every known way the dead system behaves surprisingly, with a
 * ruling on whether a replacement must reproduce it or fix it.
 */

export type InputType = "number" | "integer" | "text" | "date" | "boolean";

export interface CapsuleInput {
  name: string;
  /** A1 address on the capsule's sheet, e.g. "B2". */
  cell: string;
  type: InputType;
  description?: string;
  min?: number;
  max?: number;
  /** Decimal places for generated numbers (e.g. 2 for money). */
  decimals?: number;
  /** Allowed values for text inputs. */
  options?: string[];
  /** Whether the dead system accepted an empty cell here. */
  allowBlank?: boolean;
  /** ISO dates bounding generated dates. */
  minDate?: string;
  maxDate?: string;
}

export interface CapsuleOutput {
  name: string;
  cell: string;
  description?: string;
  /** Absolute tolerance when comparing numbers. Default 0 (exact). */
  tolerance?: number;
  /** "date" outputs are Excel serial numbers; render them as ISO dates. */
  type?: "number" | "text" | "date" | "boolean";
}

export type QuirkRuling = "reproduce" | "fix" | "undecided";

export interface Quirk {
  id: string;
  summary: string;
  /** A minimal input that shows the quirk. */
  example?: Record<string, CellInput>;
  ruling: QuirkRuling;
  /** Who made the ruling, and why. Becomes a requirement in the replacement's spec. */
  ruledBy?: string;
  reason?: string;
}

export interface CapsuleManifest {
  id: string;
  title: string;
  description: string;
  /** When the original system was switched off or deleted. */
  diedOn?: string;
  kind: "spreadsheet";
  workbook: string;
  sheet: string;
  inputs: CapsuleInput[];
  outputs: CapsuleOutput[];
  engine?: {
    /** Reproduce Excel's fictional 29 Feb 1900 (default true, like Excel). */
    leapYear1900?: boolean;
  };
  quirks: Quirk[];
}

/** A value fed into an input cell. null means "leave the cell blank". */
export type CellInput = number | string | boolean | null;

/** A value read back from an output cell. Errors are reported as "#DIV/0!" etc. */
export type CellOutput = number | string | boolean | null | { error: string };
