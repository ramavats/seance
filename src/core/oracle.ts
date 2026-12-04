import { HyperFormula, DetailedCellError } from "hyperformula";
import type { CapsuleManifest, CellInput, CellOutput } from "./capsule.js";
import { loadWorkbook, type LoadedWorkbook } from "./workbook.js";

/** How many cells of a referenced range to report before giving up on it. */
const RANGE_CELL_LIMIT = 50;

/** A cell (or range) a formula reads, with what was in it at the time. */
export interface CellReference {
  /** A1 address, prefixed with the sheet name if it is not the capsule's sheet. */
  cell: string;
  /** The capsule's name for this cell, when it is a named input or output. */
  name?: string;
  role?: "input" | "output";
  /** The formula in this cell, if it holds one rather than a literal value. */
  formula?: string;
  value: CellOutput;
  /** For a referenced range: the cells inside it. */
  cells?: CellReference[];
  /** Set when a range had more cells than we report. */
  truncated?: boolean;
}

/** Why one cell holds the value it holds: its formula and what that formula read. */
export interface CellExplanation {
  cell: string;
  /** null when the cell holds a literal value rather than a formula. */
  formula: string | null;
  value: CellOutput;
  references: CellReference[];
}

/**
 * The oracle: the dead system, running again, answering questions.
 *
 * `ask()` sets the input cells, recalculates the workbook and reads the output
 * cells, exactly as someone typing into the original spreadsheet would have.
 *
 * Engine: HyperFormula 3.x (GPLv3). Pinned below 4.0 on purpose: 4.0 moved to a
 * proprietary licence and returns #LIC! for every function without a paid key.
 */
export class Oracle {
  private hf: HyperFormula;
  private sheetId: number;

  private constructor(
    readonly manifest: CapsuleManifest,
    private readonly workbook: LoadedWorkbook,
  ) {
    const sheets: Record<string, LoadedWorkbook["sheets"][number]["cells"]> = {};
    for (const s of workbook.sheets) sheets[s.name] = s.cells;
    const leapYear1900 = manifest.engine?.leapYear1900 ?? true;
    this.hf = HyperFormula.buildFromSheets(sheets, {
      licenseKey: "gpl-v3",
      // Excel's 1900 date system: serial 1 = 1900-01-01 and a fictional 29 Feb 1900 exists.
      // HyperFormula only matches Excel's serial numbers with BOTH settings; with
      // leapYear1900 alone every date after Feb 1900 is off by one day.
      leapYear1900,
      nullDate: leapYear1900 ? { year: 1899, month: 12, day: 31 } : { year: 1899, month: 12, day: 30 },
      // Excel compares numbers to 15 significant digits, so 0.1+0.2=0.3 is TRUE.
      smartRounding: true,
    });
    const id = this.hf.getSheetId(manifest.sheet);
    if (id === undefined) throw new Error(`Sheet "${manifest.sheet}" not found in ${manifest.workbook}`);
    this.sheetId = id;
  }

  static fromBytes(manifest: CapsuleManifest, bytes: Uint8Array | ArrayBuffer): Oracle {
    return new Oracle(manifest, loadWorkbook(bytes));
  }

  /** Ask the dead system: what would you have answered for these inputs? */
  ask(inputs: Record<string, CellInput>): Record<string, CellOutput> {
    for (const input of this.manifest.inputs) {
      if (!(input.name in inputs)) continue;
      let value = inputs[input.name];
      if (input.type === "date" && typeof value === "string" && value !== "") value = isoToSerial(value);
      this.hf.setCellContents(this.addr(input.cell), [[value === "" ? null : value]]);
    }
    const out: Record<string, CellOutput> = {};
    for (const output of this.manifest.outputs) {
      out[output.name] = toOutput(this.hf.getCellValue(this.addr(output.cell)));
    }
    return out;
  }

  /** The inputs as they were when the workbook was last saved. */
  savedInputs(): Record<string, CellInput> {
    const res: Record<string, CellInput> = {};
    for (const input of this.manifest.inputs) {
      const v = this.hf.getCellValue(this.addr(input.cell));
      res[input.name] = v instanceof DetailedCellError ? null : (v as CellInput);
    }
    return res;
  }

  /**
   * Why did the dead system answer that? The formula in a cell, and the value
   * of everything that formula reads (Requirement 1.5).
   *
   * One level deep on purpose: a precedent that is itself a formula reports its
   * own formula text alongside its current value, but its precedents are not
   * followed. Ask again about that cell to go deeper.
   *
   * Call this straight after `ask()`: it reads the workbook as it stands now,
   * so the values shown are the ones that produced that answer.
   */
  explain(cell: string): CellExplanation {
    const addr = this.addr(cell);
    const references: CellReference[] = [];
    for (const precedent of this.hf.getCellPrecedents(addr)) {
      if ("start" in precedent) {
        // A range, e.g. a lookup table. Its cells are the values the formula read.
        const cells: CellReference[] = [];
        const values = this.hf.getRangeValues(precedent);
        for (let r = 0; r < values.length; r++) {
          for (let c = 0; c < values[r].length; c++) {
            if (cells.length >= RANGE_CELL_LIMIT) break;
            const inner = { sheet: precedent.start.sheet, row: precedent.start.row + r, col: precedent.start.col + c };
            cells.push(this.reference(inner));
          }
        }
        references.push({
          cell: this.hf.simpleCellRangeToString(precedent, this.sheetId) ?? "?",
          value: null,
          cells,
          truncated: cells.length >= RANGE_CELL_LIMIT ? true : undefined,
        });
      } else {
        references.push(this.reference(precedent));
      }
    }
    return {
      cell,
      formula: this.hf.getCellFormula(addr) ?? null,
      value: toOutput(this.hf.getCellValue(addr)),
      references,
    };
  }

  /** One referenced cell: where it is, what is in it, what it is called in the capsule. */
  private reference(addr: { sheet: number; row: number; col: number }): CellReference {
    const a1 = this.hf.simpleCellAddressToString(addr, this.sheetId) ?? "?";
    const bare = a1.includes("!") ? a1.slice(a1.indexOf("!") + 1) : a1;
    const sameSheet = addr.sheet === this.sheetId;
    const input = sameSheet ? this.manifest.inputs.find((i) => i.cell === bare) : undefined;
    const output = sameSheet ? this.manifest.outputs.find((o) => o.cell === bare) : undefined;
    return {
      cell: a1,
      name: input?.name ?? output?.name,
      role: input ? "input" : output ? "output" : undefined,
      formula: this.hf.getCellFormula(addr) ?? undefined,
      value: toOutput(this.hf.getCellValue(addr)),
    };
  }

  /**
   * Fidelity check: does our engine agree with Excel's own last answers?
   *
   * Compares every formula cell's cached value (written by Excel on save)
   * with what HyperFormula computes for the same saved inputs. Any mismatch
   * means the capsule cannot be trusted for that cell until it is ruled on.
   */
  fidelity(): { checked: number; mismatches: { cell: string; excel: unknown; engine: CellOutput }[]; note?: string } {
    const sheet = this.workbook.sheets.find((s) => s.name === this.manifest.sheet)!;
    const fresh = new Oracle(this.manifest, this.workbook);
    const mismatches: { cell: string; excel: unknown; engine: CellOutput }[] = [];
    let checked = 0;
    for (const [cell, excel] of Object.entries(sheet.cached)) {
      checked++;
      const engine = toOutput(fresh.hf.getCellValue(fresh.addr(cell)));
      const same =
        typeof excel === "number" && typeof engine === "number"
          ? Math.abs(excel - engine) <= 1e-9 * Math.max(1, Math.abs(excel))
          : excel === engine;
      if (!same) mismatches.push({ cell, excel, engine });
    }
    return checked === 0
      ? { checked, mismatches, note: "No cached values: open and save the workbook in Excel once, so the file carries Excel's own answers." }
      : { checked, mismatches };
  }

  private addr(a1: string) {
    const a = this.hf.simpleCellAddressFromString(a1, this.sheetId);
    if (!a) throw new Error(`Bad cell address "${a1}"`);
    return a;
  }
}

function toOutput(v: unknown): CellOutput {
  if (v instanceof DetailedCellError) return { error: String(v.value) };
  if (v === undefined) return null;
  return v as CellOutput;
}

/** ISO date (YYYY-MM-DD) to Excel serial number (1900 date system, dates after 1 Mar 1900). */
export function isoToSerial(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86_400_000;
}

/** Excel serial number to ISO date. */
export function serialToIso(serial: number): string {
  return new Date(Date.UTC(1899, 11, 30) + Math.round(serial) * 86_400_000).toISOString().slice(0, 10);
}
